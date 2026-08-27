import type { Metadata } from "next";
import Link from "next/link";
import { ApprovalGate } from "@/components/operator/ApprovalGate";
import { DiffView } from "@/components/operator/DiffView";
import { RedTeamReport } from "@/components/operator/RedTeamReport";
import { SlaBadge } from "@/components/operator/SlaBadge";
import { StateChip } from "@/components/operator/StateChip";
import { FixtureNote, PageHeading, Panel } from "@/components/operator/primitives";
import { PrintButton } from "@/lib/pdf/PrintButton";
import { PrintFooter } from "@/lib/pdf/PrintFooter";
import { dossierFor } from "@/demo/operator/brief";
import { briefContentHash, shortHash } from "@/demo/operator/derive";
import { ENGAGEMENTS, STATE_LABEL, slaFor } from "@/demo/operator/engagements";
import type { BriefVersion } from "@/demo/operator/types";
import { OPERATOR_NAME, formatInstant, resolveEngagement } from "../../../_lib/console";
import { MetaItem } from "../../../_lib/ui";

/**
 * THE BRIEF EDITOR AND ITS APPROVAL GATE.
 *
 * Three things happen on this page and they are deliberately not collapsed into
 * one another:
 *
 *   1. The diff shows what the coach changed about the agent’s draft. Word level,
 *      because "the filing does not state a headcount" replacing "laid off 340
 *      people" is the whole story of a red-team pass.
 *   2. The red-team report separates STRUCK from BLOCKED. A struck claim was
 *      removed and rewritten and the brief is fine. A blocked claim is one whose
 *      quoted span no longer matches its source, and that stops delivery. It is
 *      not a warning and it does not get a yellow chip.
 *   3. The approval binds a SHA-256 of the content, not a row id. Change one word
 *      and the hash is different, so the approval no longer describes anything
 *      that exists and every gate has to run again.
 */
type Params = { params: Promise<{ id: string }> };

export function generateStaticParams() {
  return ENGAGEMENTS.map((e) => ({ id: e.id }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const { engagement } = resolveEngagement(id);
  return {
    title: `Brief · ${engagement.id}`,
    description: `Brief editor and approval gate for ${engagement.employerName} — ${engagement.roleTitle}.`,
  };
}

export default async function BriefEditorPage({ params }: Params) {
  const { id } = await params;
  const { engagement, fellBack, requestedId } = resolveEngagement(id);
  const dossier = dossierFor(engagement.id);
  const sla = slaFor(engagement);

  const header = (
    <>
      <PageHeading
        eyebrow={`Brief editor · ${engagement.id}`}
        title={engagement.employerName}
        lede={
          <>
            {engagement.roleTitle}
            {engagement.level ? ` · ${engagement.level}` : ""} · {engagement.locationLabel} ·{" "}
            {engagement.candidateRef}. Agents propose; a named coach ships.
          </>
        }
        right={<SlaBadge band={sla.band} label={sla.label} note={sla.stoppedNote} elapsedFraction={sla.elapsedFraction} />}
      />

      {fellBack ? (
        <FixtureNote>
          No engagement is called <code className="font-mono">{requestedId}</code>. The console has opened the
          worked example <code className="font-mono">{engagement.id}</code> instead of dead-ending on a 404.{" "}
          <Link
            href="/ops"
            className="underline decoration-current underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Back to the queue
          </Link>
          .
        </FixtureNote>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-rule bg-paper-raised px-5 py-3.5">
        <StateChip state={engagement.state} />
        <MetaItem label="State">{STATE_LABEL[engagement.state]}</MetaItem>
        <MetaItem label="Coach">{engagement.operator ?? "unassigned"}</MetaItem>
        <MetaItem label="Due">{formatInstant(engagement.dueAt)}</MetaItem>
        <Link
          href={`/ops/runs/${engagement.id}`}
          className="ml-auto text-[12px] text-accent underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Open the run inspector
        </Link>
      </div>
    </>
  );

  if (!dossier) {
    return (
      <div className="space-y-8">
        {header}
        <Panel title="No draft on file yet">
          <div className="space-y-4 px-5 py-6 text-[13px] leading-relaxed text-ink-soft">
            <p>
              <span className="font-medium text-ink">{engagement.employerName}</span> is in{" "}
              <span className="font-medium text-ink">{STATE_LABEL[engagement.state]}</span>. The brief writer
              has not produced a draft for this engagement, so there is nothing to diff, nothing for the red
              team to have struck, and nothing an approval could bind to.
            </p>
            <p>
              This is a state, not an error, and it is shown rather than spun on. The editor opens when{" "}
              <code className="font-mono text-[12px]">brief_writer</code> and{" "}
              <code className="font-mono text-[12px]">red_team</code> have both run — the run inspector shows
              exactly how far the graph has got.
            </p>
            {engagement.note ? <p className="text-ink-faint">{engagement.note}</p> : null}
            <p className="flex flex-wrap gap-x-5 gap-y-2 pt-1">
              <Link
                href={`/ops/runs/${engagement.id}`}
                className="text-accent underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Run inspector for {engagement.id}
              </Link>
              <Link
                href="/ops"
                className="text-accent underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Back to the queue
              </Link>
            </p>
          </div>
        </Panel>
      </div>
    );
  }

  const byId = new Map<string, BriefVersion>(dossier.versions.map((v) => [v.id, v]));
  const draft = byId.get(dossier.agentDraftId) ?? dossier.versions[0];
  const current = byId.get(dossier.currentId) ?? dossier.versions[dossier.versions.length - 1];
  const approvedVersion = dossier.approvedVersionId ? (byId.get(dossier.approvedVersionId) ?? null) : null;

  const currentHash = briefContentHash(current.lines);
  const approvalHash = approvedVersion ? briefContentHash(approvedVersion.lines) : null;
  const approvalVoid = approvalHash !== null && approvalHash !== currentHash;

  /**
   * A further coach edit that has NOT been applied. It exists so the gate can
   * demonstrate the invalidation rule with a real hash rather than an assertion:
   * one appended sentence produces a completely different SHA-256, which is
   * exactly why an approval cannot survive an edit.
   */
  const pendingLines = [
    ...current.lines,
    "If they will not move on base, ask for the signing bonus to be paid on the first cycle rather than at six months.",
  ];
  const pendingEdit = {
    label: `${current.label} + 1 line`,
    hash: briefContentHash(pendingLines),
  };

  const blockingClaim = dossier.claims.find((c) => c.deliveryBlocking) ?? null;
  const failingGates = dossier.gates.filter((g) => g.blocking && g.status === "fail");

  return (
    <div className="space-y-8">
      {header}

      <FixtureNote>
        No database is wired, so the transitions on the approval panel are local to this page and reset on
        reload. The hashes are not decorative: they are real SHA-256 digests of the whitespace-normalized
        brief text, computed on the server.
      </FixtureNote>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">
            Current version · {current.label}
          </p>
          <p className="mt-1 break-all font-mono text-[11px] leading-relaxed text-ink">sha256:{currentHash}</p>
          {approvalVoid ? (
            <p className="mt-2 inline-block rounded-sm border border-critical/45 bg-critical/10 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-critical">
              Approval void · bound to {shortHash(approvalHash ?? "")}, which is not this content
            </p>
          ) : null}
        </div>
        <PrintButton
          label="Print / save as PDF"
          hint="The footer carries the version, the content hash and the approval it is bound to, so a printed copy stays checkable against this console."
        />
      </div>

      {failingGates.length > 0 ? (
        <div
          role="alert"
          className="rounded-lg border border-critical/45 bg-critical/8 px-5 py-4"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-critical">
            Delivery blocked
          </p>
          <p className="mt-1.5 max-w-3xl text-[13px] leading-relaxed text-ink-soft">
            {failingGates.map((g) => `${g.label}: ${g.detail}`).join(" ")}
          </p>
        </div>
      ) : null}

      <Panel
        title="Agent draft against the operator version"
        subtitle={
          <>
            {draft.label} by <span className="font-medium text-ink">{draft.authorName}</span> on the left;{" "}
            {current.label} by <span className="font-medium text-ink">{current.authorName}</span> on the
            right. Word-level, because which words changed is the point.
          </>
        }
      >
        <DiffView
          leftLines={draft.lines}
          rightLines={current.lines}
          leftLabel={`${draft.label} · ${draft.authorName}`}
          rightLabel={`${current.label} · ${current.authorName}`}
        />
      </Panel>

      <Panel
        title="Red team"
        subtitle="Every claim the writer made and what happened to it. Struck means removed and rewritten. Blocked means the quoted span no longer matches its source, which stops delivery outright."
      >
        <RedTeamReport
          claims={dossier.claims}
          mismatch={
            dossier.mismatchCitation
              ? {
                  publisher: dossier.mismatchCitation.publisher,
                  locator: dossier.mismatchCitation.locator,
                  canonicalUri: dossier.mismatchCitation.canonicalUri,
                  storedQuote: dossier.mismatchCitation.storedQuote,
                  sourceQuote: dossier.mismatchCitation.sourceQuote,
                }
              : null
          }
        />
      </Panel>

      <Panel
        title="Approval"
        subtitle={
          <>
            An approval binds a content hash, not a row id — it says a named human takes responsibility for
            exactly these bytes. Any edit afterwards changes the bytes, so the approval is void and every
            gate must run again against the new hash. There is no path to delivery that skips them.
          </>
        }
      >
        <ApprovalGate
          operatorName={engagement.operator ?? OPERATOR_NAME}
          currentVersionLabel={current.label}
          currentVersionHash={currentHash}
          priorApproval={
            approvedVersion && approvalHash
              ? {
                  versionLabel: approvedVersion.label,
                  versionHash: approvalHash,
                  approvedBy: dossier.approvedBy ?? "unknown",
                  approvedAt: dossier.approvedAt ? formatInstant(dossier.approvedAt) : "unknown",
                }
              : null
          }
          gates={dossier.gates}
          blockingClaimId={blockingClaim ? blockingClaim.id : null}
          pendingEdit={pendingEdit}
        />
      </Panel>

      <Panel
        title={`Version history (${dossier.versions.length})`}
        subtitle="Each version is hashed the way an approval hashes it: whitespace-normalized, then SHA-256. Two versions that differ by one sentence share no part of their digest."
      >
        <ol className="divide-y divide-rule">
          {dossier.versions.map((v) => {
            const hash = briefContentHash(v.lines);
            const isCurrent = v.id === dossier.currentId;
            const isDraft = v.id === dossier.agentDraftId;
            const isApproved = v.id === dossier.approvedVersionId;
            return (
              <li key={v.id} className="px-5 py-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
                  <span className="tnum font-display text-lg leading-none text-ink">v{v.n}</span>
                  <span className="text-[13px] font-medium text-ink">{v.label}</span>
                  <span className="text-[11px] text-ink-faint">
                    {v.author === "agent" ? "written by" : "edited by"} {v.authorName} ·{" "}
                    {formatInstant(v.createdAt)}
                  </span>
                  {isDraft ? (
                    <span className="rounded-sm border border-rule bg-paper-sunken px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
                      Agent draft
                    </span>
                  ) : null}
                  {isCurrent ? (
                    <span className="rounded-sm border border-accent/40 bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-accent-ink">
                      Current
                    </span>
                  ) : null}
                  {isApproved ? (
                    <span
                      className={`rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] ${
                        isCurrent
                          ? "border-good/45 bg-good/10 text-good"
                          : "border-critical/45 bg-critical/10 text-critical"
                      }`}
                    >
                      {isCurrent ? "Approved" : "Approval superseded"}
                    </span>
                  ) : null}
                  <code className="tnum ml-auto font-mono text-[11px] text-ink-faint" title={hash}>
                    sha256:{shortHash(hash)}
                  </code>
                </div>
                <p className="tnum mt-1.5 text-[12px] leading-relaxed text-ink-soft">
                  {v.note} <span className="text-ink-faint">{v.lines.length} lines.</span>
                </p>
              </li>
            );
          })}
        </ol>
      </Panel>

      <PrintFooter
        engagementId={engagement.id}
        versionLabel={current.label}
        contentHash={currentHash}
        approvalHash={approvalHash}
        approvedBy={dossier.approvedBy}
        approvedAt={dossier.approvedAt ? formatInstant(dossier.approvedAt) : null}
        printedNote="Internal working copy. Offerproof provides compensation research and negotiation coaching; it is not legal, tax, or financial advice, and it is not a law firm."
      />
    </div>
  );
}
