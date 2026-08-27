import type { Finding, Passage } from "@/contracts/evidence";
import type { Calculation, Claim } from "@/evidence/claim";
import { validateCitation } from "@/evidence/citation";
import { validateNumberTrace } from "@/evidence/numberTrace";
import { isDeliverableForMaterialClaim } from "@/evidence/provenance";
import { verifyPassageAgainstSnapshot, type SourceSnapshot } from "@/evidence/snapshot";
import { findConclusoryLanguage, findProhibitedLegalLanguage } from "@/agents/company/language";

export const REDTEAM_AGENT_KEY = "redteam";

export type StrikeReason =
  | "unsupported_material_claim"
  | "untraced_number"
  | "prohibited_legal_conclusion"
  | "conclusory_language"
  | "simulated_evidence_backing_material_claim";

export interface Strike {
  readonly claimId: string;
  readonly reason: StrikeReason;
  readonly detail: string;
}

export type DeliveryFailureReason =
  | "citation_quote_mismatch"
  | "citation_passage_missing"
  | "passage_does_not_match_snapshot"
  /** A passage citing a sourceKey with no supplied snapshot: unanchorable, so unverifiable. */
  | "passage_has_no_snapshot"
  /** Two snapshots under one key: "which one did this quote come from?" has no answer. */
  | "duplicate_snapshot_key"
  | "no_material_claim_survives";

export interface DeliveryFailure {
  readonly claimId: string | null;
  readonly reason: DeliveryFailureReason;
  readonly detail: string;
}

export interface RedTeamInput {
  readonly claims: readonly Claim[];
  readonly passages: readonly Passage[];
  readonly snapshots: readonly SourceSnapshot[];
  readonly calculations: readonly Calculation[];
  readonly findings?: readonly Finding[];
  /** Off by default: synthetic evidence must not back a material claim. */
  readonly allowSimulated?: boolean;
  readonly reviewedAt?: string;
}

export interface RedTeamVerdict {
  readonly gate: "pass" | "fail";
  readonly struck: readonly Strike[];
  readonly deliveryFailures: readonly DeliveryFailure[];
  readonly survivingClaims: readonly Claim[];
  readonly operatorAction: "deliver" | "manual_review_required";
  /**
   * Always "none". On failure the brief goes to a human, and the pipeline does
   * NOT quietly re-run the agents that produced the bad claim — an automatic
   * retry loop turns a caught fabrication into a slot-machine pull until one
   * happens to pass.
   */
  readonly rerunPolicy: "none";
  readonly reviewedAt: string;
  readonly checkedClaims: number;
}

/**
 * THE DELIVERY GATE.
 *
 * It attacks the assembled brief before any human sees it, and it STRIKES
 * rather than softens: a claim that cannot be supported is removed, not hedged
 * with "may" or "appears to". Hedging a fabrication leaves the fabrication in
 * the document.
 *
 * Two severities:
 *   - STRIKE      — the claim is dropped, the rest of the brief still ships.
 *   - FAIL DELIVERY — nothing ships. Reserved for a citation whose quoted text
 *     does not byte-match its snapshot, because that is not a weak claim, it is
 *     a fabricated quotation, and one of those invalidates the whole document.
 */
export function runRedTeam(input: RedTeamInput): RedTeamVerdict {
  const reviewedAt = input.reviewedAt ?? new Date().toISOString();
  const struck: Strike[] = [];
  const deliveryFailures: DeliveryFailure[] = [];
  const strickenIds = new Set<string>();

  const passageById = new Map(input.passages.map((p) => [p.id, p]));
  const snapshotByKey = new Map(input.snapshots.map((s) => [s.key, s]));

  // A duplicated snapshot key makes "which snapshot did this quote come from?"
  // unanswerable, so it is a delivery failure rather than a silent last-wins.
  {
    const seen = new Set<string>();
    for (const snap of input.snapshots) {
      if (seen.has(snap.key)) {
        deliveryFailures.push({
          claimId: null,
          reason: "duplicate_snapshot_key",
          detail: `snapshot key "${snap.key}" was supplied more than once; citations against it are ambiguous`,
        });
      }
      seen.add(snap.key);
    }
  }

  // Every passage in play must still match the snapshot it claims to come from.
  for (const passage of input.passages) {
    const snapshot = snapshotByKey.get(passage.sourceKey);
    if (!snapshot) {
      // FAIL CLOSED. `continue` here was a fail-open hole: a caller could supply
      // a passage whose sourceKey names no snapshot, the quote would byte-match
      // that caller-supplied text, and a fabricated claim would ship unchecked.
      // An unanchored passage is indistinguishable from an invented one.
      deliveryFailures.push({
        claimId: null,
        reason: "passage_has_no_snapshot",
        detail:
          `passage ${passage.id} cites sourceKey "${passage.sourceKey}", for which no immutable ` +
          `snapshot was supplied. A quote that cannot be anchored to a snapshot cannot be verified.`,
      });
      continue;
    }
    if (!verifyPassageAgainstSnapshot(passage, snapshot)) {
      deliveryFailures.push({
        claimId: null,
        reason: "passage_does_not_match_snapshot",
        detail: `passage ${passage.id} does not byte-match snapshot ${snapshot.key} at its recorded offsets`,
      });
    }
  }

  for (const claim of input.claims) {
    const citation = validateCitation(claim, input.passages);
    for (const failure of citation.failures) {
      if (failure.reason === "quote_not_byte_matching") {
        deliveryFailures.push({
          claimId: claim.id,
          reason: "citation_quote_mismatch",
          detail:
            `quoted text does not byte-match passage ${failure.passageId}. ` +
            `quoted: ${JSON.stringify(failure.quoted.slice(0, 120))}`,
        });
      } else {
        deliveryFailures.push({
          claimId: claim.id,
          reason: "citation_passage_missing",
          detail: `claim cites passage ${failure.passageId}, which is not in the snapshot set`,
        });
      }
    }

    if (claim.materiality === "material" && claim.passageIds.length === 0) {
      strike(claim.id, "unsupported_material_claim", "material claim carries no supporting passage");
    }

    const trace = validateNumberTrace(claim, input.calculations, input.passages);
    for (const f of trace.failures) {
      strike(
        claim.id,
        "untraced_number",
        `rendered "${f.rendered}" does not resolve to ${f.calculationId}.${f.outputPath} (${f.reason})`,
      );
    }
    for (const token of trace.untraced) {
      strike(claim.id, "untraced_number", `number "${token}" has no calculation and no supporting passage`);
    }

    for (const v of findProhibitedLegalLanguage(claim.text)) {
      strike(claim.id, "prohibited_legal_conclusion", `legal conclusion "${v.term}": …${v.context}…`);
    }
    for (const v of findConclusoryLanguage(claim.text)) {
      strike(claim.id, "conclusory_language", `conclusory language "${v.term}": …${v.context}…`);
    }

    if (claim.materiality === "material") {
      const supporting = claim.passageIds
        .map((id) => passageById.get(id))
        .filter((p): p is Passage => Boolean(p));
      const simulated = supporting.filter((p) => {
        const snap = snapshotByKey.get(p.sourceKey);
        return snap ? snap.ref.provenance === "simulated" : false;
      });
      if (
        supporting.length > 0 &&
        simulated.length === supporting.length &&
        !isDeliverableForMaterialClaim("simulated", input.allowSimulated ?? false)
      ) {
        strike(
          claim.id,
          "simulated_evidence_backing_material_claim",
          "every supporting passage comes from synthetic data",
        );
      }
    }
  }

  const survivingClaims = input.claims.filter((c) => !strickenIds.has(c.id));
  const materialSurvivors = survivingClaims.filter((c) => c.materiality === "material");
  const hadMaterial = input.claims.some((c) => c.materiality === "material");
  if (hadMaterial && materialSurvivors.length === 0) {
    deliveryFailures.push({
      claimId: null,
      reason: "no_material_claim_survives",
      detail: "every material claim was struck; there is nothing left to deliver",
    });
  }

  const gate = deliveryFailures.length === 0 ? "pass" : "fail";
  return {
    gate,
    struck,
    deliveryFailures,
    survivingClaims,
    operatorAction: gate === "pass" ? "deliver" : "manual_review_required",
    rerunPolicy: "none",
    reviewedAt,
    checkedClaims: input.claims.length,
  };

  function strike(claimId: string, reason: StrikeReason, detail: string): void {
    struck.push({ claimId, reason, detail });
    strickenIds.add(claimId);
  }
}

/** Human-readable operator report for a failed gate. */
export function formatOperatorReport(verdict: RedTeamVerdict): string {
  const lines: string[] = [];
  lines.push(`RED TEAM: ${verdict.gate.toUpperCase()} — ${verdict.operatorAction}`);
  lines.push(`reviewed ${verdict.checkedClaims} claim(s) at ${verdict.reviewedAt}`);
  if (verdict.deliveryFailures.length > 0) {
    lines.push("", "DELIVERY FAILURES (nothing ships):");
    for (const f of verdict.deliveryFailures) {
      lines.push(`  - [${f.reason}] ${f.claimId ?? "(brief)"}: ${f.detail}`);
    }
  }
  if (verdict.struck.length > 0) {
    lines.push("", "STRUCK CLAIMS:");
    for (const s of verdict.struck) lines.push(`  - [${s.reason}] ${s.claimId}: ${s.detail}`);
  }
  lines.push("", "No automatic rerun. A human decides what happens next.");
  return lines.join("\n");
}
