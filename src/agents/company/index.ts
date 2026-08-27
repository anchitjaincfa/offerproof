import type { AgentOutcome, Finding, Passage } from "@/contracts/evidence";
import type { SourceSnapshot } from "@/evidence/snapshot";
import { classifyProvenance } from "@/evidence/provenance";
import { extractPassages, itemSectionSpan } from "@/research/edgar/extract";
import type { CanonicalEmployer } from "@/research/edgar/entity";
import { UNRESOLVED_PRIVATE_REASON } from "@/research/edgar/entity";
import type { EdgarClient } from "@/research/edgar/client";
import type { EdgarFiling } from "@/research/edgar/types";
import { searchWarn, snapshotWarnNotice, type WarnAdapter, type WarnNotice } from "@/research/warn";
import { detectorsForForm, renderStatement, type Detector } from "./detectors";
import { findConclusoryLanguage, findProhibitedLegalLanguage } from "./language";

export const COMPANY_AGENT_KEY = "company";

export interface CompanyHealthData {
  readonly employerId: string;
  readonly legalName: string;
  readonly snapshotKeys: readonly string[];
  readonly passages: readonly Passage[];
  readonly filingsReviewed: number;
  readonly warnStatesQueried: readonly string[];
  readonly warnStatesUnavailable: readonly { state: string; reason: string }[];
  readonly signalCounts: Readonly<Record<string, number>>;
}

export interface CompanyHealthInput {
  readonly employer: CanonicalEmployer;
  readonly since?: string | null;
  readonly forms?: readonly string[];
  readonly filingLimit?: number;
  readonly warnAdapters?: readonly WarnAdapter[];
}

export interface CompanyHealthDeps {
  readonly edgar: EdgarClient;
}

export interface CompanyHealthResult {
  readonly outcome: AgentOutcome<CompanyHealthData>;
  readonly passages: readonly Passage[];
  readonly snapshots: readonly SourceSnapshot[];
}

const DEFAULT_FORMS = ["8-K", "10-Q", "10-K"] as const;

/**
 * Company Health.
 *
 * Deterministic end to end. Detection is regex over frozen snapshots; no model
 * is consulted, and none is required. What the agent emits is a list of things
 * a filing SAYS, each bound to the exact sentence that says it.
 */
export async function runCompanyHealthAgent(
  input: CompanyHealthInput,
  deps: CompanyHealthDeps,
): Promise<CompanyHealthResult> {
  const { employer } = input;

  // A private employer has no EDGAR presence. This is a CORRECT terminal
  // outcome, not a failure, and it must never be dressed up as "no issues
  // found" — we did not look at anything.
  if (!employer.isPublicFiler || !employer.cik) {
    return {
      outcome: {
        status: "no_data",
        reason:
          `${employer.legalName} did not resolve to an SEC filer (${employer.method}). ` +
          UNRESOLVED_PRIVATE_REASON,
      },
      passages: [],
      snapshots: [],
    };
  }

  const filings = await deps.edgar.listFilings(employer, {
    forms: input.forms ?? [...DEFAULT_FORMS],
    since: input.since ?? null,
    limit: input.filingLimit ?? 25,
  });

  const passages: Passage[] = [];
  const snapshots: SourceSnapshot[] = [];
  const findings: Finding[] = [];
  const signalCounts: Record<string, number> = {};

  for (const filing of filings) {
    // SNAPSHOT BEFORE EXTRACT. Retrieval is its own step; everything below is
    // a pure function of the frozen bytes.
    const snapshot = await deps.edgar.snapshotFiling(filing);
    snapshots.push(snapshot);

    for (const detector of detectorsForForm(filing.form)) {
      const scoped = scopeContent(snapshot, filing, detector);
      if (!scoped) continue;
      const matches = extractPassages(snapshot, [detector.rule], filing).filter(
        (m) =>
          typeof m.passage.locator.charStart === "number" &&
          m.passage.locator.charStart >= scoped.start &&
          m.passage.locator.charStart < scoped.end,
      );
      if (matches.length === 0) continue;

      for (const p of matches) passages.push(p.passage);
      signalCounts[detector.id] = (signalCounts[detector.id] ?? 0) + matches.length;
      findings.push(buildFilingFinding(detector, filing, snapshot, matches.map((m) => m.passage)));
    }
  }

  const warn = input.warnAdapters?.length
    ? await searchWarn(input.warnAdapters, { employerName: employer.legalName, since: input.since ?? null })
    : { notices: [] as readonly WarnNotice[], snapshots: [], statesQueried: [], statesUnavailable: [] };

  for (const notice of warn.notices) {
    const snap = warn.snapshots.find((s) => s.key === `state-warn:${notice.state}:${notice.id}`)
      ?? snapshotWarnNotice(notice, "state WARN record");
    if (!snapshots.some((s) => s.key === snap.key)) snapshots.push(snap);
    const passage: Passage = {
      id: `${snap.key}#0-${snap.content.length}`,
      sourceKey: snap.key,
      exactText: snap.content,
      locator: {
        charStart: 0,
        charEnd: snap.content.length,
        contentSha256: snap.contentSha256,
        state: notice.state,
        noticeId: notice.id,
        canonicalUri: notice.sourceUrl,
      },
    };
    passages.push(passage);
    signalCounts.warn_filing = (signalCounts.warn_filing ?? 0) + 1;
    findings.push({
      key: `${COMPANY_AGENT_KEY}:warn:${notice.state}:${notice.id}`,
      agentKey: COMPANY_AGENT_KEY,
      kind: "warn_filing",
      severity: "high",
      title: `WARN notice on file in ${notice.state}`,
      statement:
        `A WARN notice naming ${notice.employerName} was recorded in ${notice.state} ` +
        `with a notice date of ${notice.noticeDate} (record ${notice.id}).`,
      confidence: 0.85,
      materiality: "material",
      passageIds: [passage.id],
      provenance: snap.ref.provenance,
    });
  }

  const data: CompanyHealthData = {
    employerId: employer.employerId,
    legalName: employer.legalName,
    snapshotKeys: snapshots.map((s) => s.key),
    passages,
    filingsReviewed: filings.length,
    warnStatesQueried: warn.statesQueried,
    warnStatesUnavailable: warn.statesUnavailable,
    signalCounts,
  };

  if (findings.length === 0) {
    // "We reviewed N filings and matched no detector" is a real, honest result
    // and is reported as such rather than as an empty success.
    return {
      outcome: {
        status: "no_data",
        reason:
          `Reviewed ${filings.length} filing(s) for ${employer.legalName} ` +
          `(${employer.employerId}); no detector matched. Absence of a disclosure is not evidence of its absence in fact.`,
      },
      passages,
      snapshots,
    };
  }

  assertFindingsAreFactual(findings);
  return { outcome: { status: "ok", data, findings }, passages, snapshots };
}

function scopeContent(
  snapshot: SourceSnapshot,
  filing: EdgarFiling,
  detector: Detector,
): { start: number; end: number } | null {
  if (!detector.item || filing.form.toUpperCase() !== "8-K") {
    return { start: 0, end: snapshot.content.length };
  }
  // An 8-K detector scoped to an item must not match text from a different
  // item further down the same document.
  return itemSectionSpan(snapshot.content, detector.item);
}

function buildFilingFinding(
  detector: Detector,
  filing: EdgarFiling,
  snapshot: SourceSnapshot,
  passages: readonly Passage[],
): Finding {
  return {
    key: `${COMPANY_AGENT_KEY}:${detector.id}:${filing.accessionNumber}`,
    agentKey: COMPANY_AGENT_KEY,
    kind: detector.kind,
    severity: detector.severity,
    title: detector.title,
    statement: renderStatement(detector.statementTemplate, {
      form: filing.form,
      filed: filing.filingDate,
      accession: filing.accessionNumber,
    }),
    confidence: detector.baseConfidence,
    materiality: detector.materiality,
    passageIds: passages.map((p) => p.id),
    provenance: classifyProvenance({ kind: "sec_edgar", retrievalMode: snapshot.retrievalMode }),
  };
}

export class ConclusoryFindingError extends Error {
  constructor(findingKey: string, term: string, context: string) {
    super(`finding ${findingKey} uses conclusory language "${term}": …${context}…`);
    this.name = "ConclusoryFindingError";
  }
}

/**
 * Belt and braces: the templates are fact-shaped by construction, and this
 * asserts it at runtime too, so a future template edit fails loudly instead of
 * shipping an opinion.
 */
export function assertFindingsAreFactual(findings: readonly Finding[]): void {
  for (const f of findings) {
    if (f.passageIds.length === 0) {
      throw new Error(`finding ${f.key} has no supporting passage`);
    }
    const text = `${f.title}\n${f.statement}`;
    const conclusory = findConclusoryLanguage(text);
    if (conclusory.length > 0) {
      throw new ConclusoryFindingError(f.key, conclusory[0].term, conclusory[0].context);
    }
    const legal = findProhibitedLegalLanguage(text);
    if (legal.length > 0) {
      throw new ConclusoryFindingError(f.key, legal[0].term, legal[0].context);
    }
  }
}

export { CONCLUSORY_TERMS, PROHIBITED_LEGAL_TERMS, findConclusoryLanguage, findProhibitedLegalLanguage } from "./language";
export { DETECTORS, detectorsForForm } from "./detectors";
