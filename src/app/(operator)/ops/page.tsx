import type { Metadata } from "next";
import Link from "next/link";
import { QueueTable, type QueueTableRow } from "@/components/operator/QueueTable";
import { FixtureNote, PageHeading, Panel } from "@/components/operator/primitives";
import { sortedQueueRows } from "@/demo/operator/derive";
import { CONSOLE_NOW, SLA_HOURS } from "@/demo/operator/engagements";
import { formatInstant } from "../_lib/console";
import { StatTile } from "../_lib/ui";

/**
 * THE SLA QUEUE — the operator's home screen.
 *
 * One question, asked in the sort order rather than in a column: what breaks the
 * 48-hour promise first? Breached at the top, then under six hours, then under
 * eighteen, then everything comfortable, and everything whose clock has already
 * stopped at the bottom. An operator who reads only the first row has read the
 * most urgent thing on the console.
 *
 * The rows are derived on the server — `derive.ts` reaches for `node:crypto` and
 * money is a bigint, so every figure below is a finished string before it
 * crosses into the client table that filters them.
 */
export const metadata: Metadata = {
  title: "SLA queue",
  description: "Engagements ordered by time to breach against the 48-hour promise.",
};

export default function OpsQueuePage() {
  const rows = sortedQueueRows();

  const view: readonly QueueTableRow[] = rows.map((r) => ({
    id: r.id,
    employerName: r.employerName,
    roleTitle: r.roleTitle,
    level: r.level,
    locationLabel: r.locationLabel,
    candidateRef: r.candidateRef,
    state: r.state,
    operator: r.operator,
    slaBand: r.slaBand,
    slaLabel: r.slaLabel,
    slaNote: r.slaNote,
    elapsedFraction: r.elapsedFraction,
    agentCostText: r.agentCostText,
    runCount: r.runCount,
    failedRunCount: r.failedRunCount,
    noDataRunCount: r.noDataRunCount,
    hasDraft: r.hasDraft,
  }));

  const breached = rows.filter((r) => r.slaBand === "breached");
  const critical = rows.filter((r) => r.slaBand === "critical");
  const warning = rows.filter((r) => r.slaBand === "warning");
  const running = rows.filter((r) => r.slaBand !== "stopped");
  const unassigned = rows.filter((r) => r.operator === null);
  const failedSteps = rows.reduce((a, r) => a + r.failedRunCount, 0);

  const soonest = running[0];

  return (
    <div className="space-y-8">
      <PageHeading
        eyebrow="Operator console"
        title="Time to breach"
        lede={
          <>
            Every engagement carries the same promise: a reviewed, red-teamed, coach-approved brief within{" "}
            <span className="tnum">{SLA_HOURS}</span> hours of intake. This queue is sorted by how close each
            one is to breaking it — breached first, then under six hours, then under eighteen. Everything
            whose clock has stopped sits at the bottom, no matter how recently it stopped.
          </>
        }
        right={
          <div className="text-right">
            <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">Console clock</p>
            <p className="tnum mt-1 font-mono text-[12px] text-ink">{formatInstant(CONSOLE_NOW)}</p>
          </div>
        }
      />

      <FixtureNote>
        No database is wired in this deployment. Every row is an authored fixture, and the clock is{" "}
        <span className="tnum font-medium">{formatInstant(CONSOLE_NOW)}</span> — a fixed instant, not{" "}
        <code className="font-mono">Date.now()</code>. A countdown rendered on the server against the real
        clock hydrates to a different string than it rendered, and a demo whose colours change depending on
        when you open it cannot be reasoned about.
      </FixtureNote>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Breached"
          value={String(breached.length)}
          tone={breached.length > 0 ? "critical" : "ink"}
          note={
            breached.length > 0
              ? `${breached[0].employerName} is the worst of them at ${breached[0].slaLabel}.`
              : "Nothing has broken the promise."
          }
        />
        <StatTile
          label="Under 6 hours"
          value={String(critical.length)}
          tone={critical.length > 0 ? "critical" : "ink"}
          note="A brief still needs a coach read, a red-team pass and an approval. Six hours is not much."
        />
        <StatTile
          label="Under 18 hours"
          value={String(warning.length)}
          tone={warning.length > 0 ? "high" : "ink"}
          note="Recoverable, provided nobody waits for the six-hour band to notice them."
        />
        <StatTile
          label="Unassigned"
          value={String(unassigned.length)}
          tone={unassigned.length > 0 ? "critical" : "ink"}
          note={
            unassigned.length > 0
              ? "Nobody has picked these up. An engagement with no named operator has nobody accountable for what ships."
              : "Every live engagement has a named operator."
          }
        />
      </div>

      <Panel
        title="Queue"
        subtitle={
          <>
            {running.length} of {rows.length} engagements still have a clock running.
            {soonest ? (
              <>
                {" "}
                The next to breach is{" "}
                <Link
                  href={`/ops/runs/${soonest.id}`}
                  className="font-mono text-accent underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {soonest.id}
                </Link>{" "}
                at {soonest.slaLabel}.
              </>
            ) : null}
            {failedSteps > 0 ? (
              <> {failedSteps} agent steps have failed across the queue and are shown per engagement.</>
            ) : null}
          </>
        }
      >
        <QueueTable rows={view} />
      </Panel>

      <Panel title="How to read a row">
        <div className="grid gap-x-8 gap-y-4 px-5 py-4 text-[12px] leading-relaxed text-ink-soft sm:grid-cols-2">
          <p>
            <span className="font-medium text-ink">Time remaining</span> is signed against the due instant,
            not against a target. Once a brief is delivered the clock stops and the row records how long it
            actually took and whether that was inside the promise.
          </p>
          <p>
            <span className="font-medium text-ink">Runs</span> counts the agent steps that have left the
            queue. <span className="text-low">No data</span> is counted separately from{" "}
            <span className="text-critical">failed</span> on purpose: a source with nothing to say about an
            employer has answered the question, and an engagement carrying one is not a broken engagement.
          </p>
          <p>
            <span className="font-medium text-ink">Agent spend</span> is the modelled model cost of that
            engagement’s runs only. Coach minutes are the larger number and they live on the unit-economics
            surface, where the $299 price is the yardstick.
          </p>
          <p>
            <span className="font-medium text-ink">Brief</span> is greyed where no draft exists yet. It still
            opens — the editor renders the state the engagement is actually in rather than an empty page.
          </p>
        </div>
      </Panel>
    </div>
  );
}
