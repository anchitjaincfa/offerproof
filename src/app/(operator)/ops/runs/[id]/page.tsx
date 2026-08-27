import type { Metadata } from "next";
import Link from "next/link";
import { DagView } from "@/components/operator/DagView";
import { RunTimeline, type RunCitationItem, type RunTimelineItem } from "@/components/operator/RunTimeline";
import { SlaBadge } from "@/components/operator/SlaBadge";
import { StateChip } from "@/components/operator/StateChip";
import { DisabledControl, FixtureNote, PageHeading, Panel } from "@/components/operator/primitives";
import { runRowsFor, shortHash } from "@/demo/operator/derive";
import { dossierFor } from "@/demo/operator/brief";
import { ENGAGEMENTS, STATE_LABEL, slaFor } from "@/demo/operator/engagements";
import { formatDuration, formatMicros, formatTokens } from "@/demo/operator/rates";
import { AGENT_META, DAG_EDGES, DAG_NODES } from "@/demo/operator/runs";
import type { RunState } from "@/demo/operator/types";
import { formatInstant, resolveEngagement } from "../../../_lib/console";
import { MetaItem, StatTile } from "../../../_lib/ui";

/**
 * THE RUN INSPECTOR.
 *
 * Nine agent steps per engagement, and for each one everything needed to decide
 * whether to trust what it produced: which model was asked for, which model the
 * API says it actually served, the contract, prompt and policy versions it ran
 * under, the input hash, the tokens, the modelled cost, the duration, and the
 * sanitized error if it failed.
 *
 * The distinction this page exists to protect: `no_data` is a TERMINAL and
 * LEGITIMATE outcome. A registry that holds no notice about an employer has
 * answered the question. Painting it the same red as a crashed step teaches an
 * operator to ignore red, which is the opposite of what a triage surface is for.
 */
type Params = { params: Promise<{ id: string }> };

export function generateStaticParams() {
  return ENGAGEMENTS.map((e) => ({ id: e.id }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const { engagement } = resolveEngagement(id);
  return {
    title: `Runs · ${engagement.id}`,
    description: `Agent runs for ${engagement.employerName} — ${engagement.roleTitle}.`,
  };
}

export default async function RunInspectorPage({ params }: Params) {
  const { id } = await params;
  const { engagement, fellBack, requestedId } = resolveEngagement(id);

  const rows = runRowsFor(engagement.id);
  const sla = slaFor(engagement);
  const hasDraft = Boolean(dossierFor(engagement.id));

  const items: readonly RunTimelineItem[] = rows.map((r) => {
    const meta = AGENT_META[r.agentKey];
    const citations: readonly RunCitationItem[] = r.citations.map((c) => ({
      passageId: c.passageId,
      publisher: c.publisher,
      canonicalUri: c.canonicalUri,
      locator: c.locator,
      publishedAt: c.publishedAt,
      fetchedAt: formatInstant(c.fetchedAt),
      storedQuote: c.storedQuote,
      sourceQuote: c.sourceQuote,
      matches: c.storedQuote === c.sourceQuote,
    }));
    return {
      id: r.id,
      agentKey: r.agentKey,
      agentLabel: meta.label,
      purpose: meta.purpose,
      state: r.state,
      attempt: r.attempt,
      maxAttempts: r.maxAttempts,
      modelRequested: r.modelRequested,
      modelServed: r.modelServed,
      servedNote: r.servedNote,
      contractVersion: r.contractVersion,
      promptVersion: r.promptVersion,
      policyVersion: r.policyVersion,
      inputHash: r.inputHash,
      inputHashShort: shortHash(r.inputHash),
      tokensInText: formatTokens(r.tokensIn),
      tokensOutText: formatTokens(r.tokensOut),
      tokensCachedText: formatTokens(r.tokensCached),
      costText: formatMicros(r.costMicros, 4),
      durationText: r.durationMs > 0 ? formatDuration(r.durationMs) : "not started",
      startedAtText: formatInstant(r.startedAt),
      finishedAtText: r.finishedAt ? formatInstant(r.finishedAt) : "still open",
      noDataReason: r.noDataReason,
      error: r.error,
      citations,
    };
  });

  const states: Record<string, RunState> = {};
  for (const r of rows) states[r.agentKey] = r.state;

  const okCount = rows.filter((r) => r.state === "ok").length;
  const noDataCount = rows.filter((r) => r.state === "no_data").length;
  const failedCount = rows.filter((r) => r.state === "failed").length;
  const queuedCount = rows.filter((r) => r.state === "queued").length;
  const retried = rows.filter((r) => r.attempt > 1);
  const substituted = rows.filter((r) => r.modelServed !== r.modelRequested);
  const mismatched = rows.flatMap((r) => r.citations.filter((c) => c.storedQuote !== c.sourceQuote));

  const spendMicros = rows.reduce((a, r) => a + r.costMicros, 0n);
  const tokensIn = rows.reduce((a, r) => a + r.tokensIn, 0);
  const tokensOut = rows.reduce((a, r) => a + r.tokensOut, 0);
  const tokensCached = rows.reduce((a, r) => a + r.tokensCached, 0);
  const wallMs = rows.reduce((a, r) => a + r.durationMs, 0);

  return (
    <div className="space-y-8">
      <PageHeading
        eyebrow={`Run inspector · ${engagement.id}`}
        title={engagement.employerName}
        lede={
          <>
            {engagement.roleTitle}
            {engagement.level ? ` · ${engagement.level}` : ""} · {engagement.locationLabel} ·{" "}
            {engagement.candidateRef}. Nine agent steps, each recorded with the model it asked for, the
            model the API says it served, the versions it ran under and what it cost.
          </>
        }
        right={<SlaBadge band={sla.band} label={sla.label} note={sla.stoppedNote} elapsedFraction={sla.elapsedFraction} />}
      />

      {fellBack ? (
        <FixtureNote>
          No engagement is called <code className="font-mono">{requestedId}</code>. Rather than dead-end on a
          404, the console has opened the worked example{" "}
          <code className="font-mono">{engagement.id}</code> — the fullest specimen it holds.{" "}
          <Link
            href="/ops"
            className="underline decoration-current underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Back to the queue
          </Link>
          .
        </FixtureNote>
      ) : (
        <FixtureNote>
          No database and no model key are wired in this deployment. The runs below are authored fixtures and
          every dollar figure is modelled from the published rate card, so the numbers agree with each other
          and with nothing else.
        </FixtureNote>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-rule bg-paper-raised px-5 py-3.5">
        <StateChip state={engagement.state} />
        <MetaItem label="State">{STATE_LABEL[engagement.state]}</MetaItem>
        <MetaItem label="Operator">{engagement.operator ?? "unassigned"}</MetaItem>
        <MetaItem label="Started">{formatInstant(engagement.startedAt)}</MetaItem>
        <MetaItem label="Due">{formatInstant(engagement.dueAt)}</MetaItem>
        <MetaItem label="Delivered">
          {engagement.deliveredAt ? formatInstant(engagement.deliveredAt) : "not yet"}
        </MetaItem>
        <Link
          href={`/ops/brief/${engagement.id}`}
          className="ml-auto text-[12px] text-accent underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {hasDraft ? "Open the brief editor" : "Brief editor (no draft yet)"}
        </Link>
      </div>

      {engagement.note ? (
        <p className="max-w-3xl text-[13px] leading-relaxed text-ink-soft">{engagement.note}</p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Produced data"
          value={String(okCount)}
          tone="good"
          note={`${queuedCount} of ${rows.length} steps have not started.`}
        />
        <StatTile
          label="No data"
          value={String(noDataCount)}
          tone="low"
          note="Terminal and correct. The source was reachable and had nothing to say about this employer; the brief must say so rather than quietly omit it."
        />
        <StatTile
          label="Failed"
          value={String(failedCount)}
          tone={failedCount > 0 ? "critical" : "ink"}
          note={
            failedCount > 0
              ? "The step did not answer. This is the only outcome that means something is broken."
              : "No step failed to answer."
          }
        />
        <StatTile
          label="Modelled spend"
          value={formatMicros(spendMicros, 2)}
          note={`${formatTokens(tokensIn)} in · ${formatTokens(tokensOut)} out · ${formatTokens(tokensCached)} cached · ${formatDuration(wallMs)} of model time.`}
        />
      </div>

      {(retried.length > 0 || substituted.length > 0 || mismatched.length > 0) ? (
        <Panel title="Worth a second look">
          <ul className="divide-y divide-rule">
            {substituted.map((r) => (
              <li key={`served-${r.id}`} className="px-5 py-3.5 text-[13px] leading-relaxed text-ink-soft">
                <span className="font-medium text-medium">Model substituted · </span>
                {AGENT_META[r.agentKey].label} asked for{" "}
                <code className="font-mono text-[12px]">{r.modelRequested}</code> and{" "}
                <code className="font-mono text-[12px]">response.model</code> came back as{" "}
                <code className="font-mono text-[12px]">{r.modelServed}</code>. The console records what was
                served, not what was hoped for, and bills at the served rate.
              </li>
            ))}
            {retried.map((r) => (
              <li key={`retry-${r.id}`} className="tnum px-5 py-3.5 text-[13px] leading-relaxed text-ink-soft">
                <span className="font-medium text-ink">Retried · </span>
                {AGENT_META[r.agentKey].label} settled on attempt {r.attempt} of {r.maxAttempts}. Every
                attempt is billed, which is why the retried engagements are the thin ones.
              </li>
            ))}
            {mismatched.map((c) => (
              <li key={`mismatch-${c.passageId}`} className="px-5 py-3.5 text-[13px] leading-relaxed text-ink-soft">
                <span className="font-medium text-critical">Quote mismatch · </span>
                <code className="font-mono text-[12px]">{c.passageId}</code> no longer reads at{" "}
                {c.locator} the way the run stored it. Nothing resting on it may be delivered until an
                operator re-anchors it; the brief editor holds the approval closed on exactly this.
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <Panel
        title="Run graph"
        subtitle="Dependencies as declared by the registry. A node is outlined in the colour of its terminal state, and the legend spells out the one that matters: no data is not a failure."
      >
        <div className="px-5 py-5">
          <DagView nodes={DAG_NODES} edges={DAG_EDGES} states={states} titleId={`dag-${engagement.id}`} />
        </div>
      </Panel>

      <Panel
        title={`Agent runs (${rows.length})`}
        subtitle="In the order they were attempted. Open a citation to compare the span the run stored against the source text at that locator today."
        right={
          <DisabledControl
            id={`rerun-all-${engagement.id}`}
            label="Re-run the whole graph"
            reason="Re-running writes new agent_run rows and enqueues work for the coordinator. No database and no job runner are wired in this deployment, so the control would have nothing to write to."
          />
        }
      >
        {items.length > 0 ? (
          <RunTimeline items={items} />
        ) : (
          <p className="px-5 py-10 text-center text-[13px] text-ink-faint">
            This engagement has no agent runs on file.
          </p>
        )}
      </Panel>
    </div>
  );
}
