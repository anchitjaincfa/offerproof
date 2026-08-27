import type { EngagementState, RunState } from "@/demo/operator/types";

/**
 * Lifecycle state, carried by colour so a queue can be triaged before a word is
 * read. `coach_review` is deliberately the loudest of the working states: it is
 * the only one where the bottleneck is a person, and the whole premise of this
 * console is that a person is accountable for what ships.
 */
const ENGAGEMENT_STYLE: Readonly<Record<EngagementState, { cls: string; label: string }>> = {
  intake: { cls: "border-rule bg-paper-sunken text-ink-soft", label: "Intake" },
  researching: { cls: "border-low/40 bg-low/10 text-low", label: "Researching" },
  drafted: { cls: "border-medium/40 bg-medium/10 text-medium", label: "Drafted" },
  coach_review: { cls: "border-high/45 bg-high/12 text-high", label: "Coach review" },
  delivered: { cls: "border-good/40 bg-good/10 text-good", label: "Delivered" },
  negotiating: { cls: "border-accent/40 bg-accent-soft text-accent-ink", label: "Negotiating" },
  closed: { cls: "border-rule bg-paper-sunken text-ink-faint", label: "Closed" },
};

export function StateChip({ state }: { state: EngagementState }) {
  const s = ENGAGEMENT_STYLE[state];
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] ${s.cls}`}
    >
      {s.label}
    </span>
  );
}

/**
 * Run state, and the one distinction that matters most on this console:
 * `no_data` is a legitimate terminal outcome, not a failure. A source that has
 * nothing to say about an employer answered the question. It is given the
 * neutral treatment and an explicit label so a run containing one never reads
 * as broken.
 */
const RUN_STYLE: Readonly<Record<RunState, { cls: string; label: string }>> = {
  queued: { cls: "border-rule bg-paper-sunken text-ink-faint", label: "Queued" },
  running: { cls: "border-accent/40 bg-accent-soft text-accent-ink", label: "Running" },
  ok: { cls: "border-good/40 bg-good/10 text-good", label: "OK" },
  no_data: { cls: "border-low/45 bg-low/10 text-low", label: "No data" },
  failed: { cls: "border-critical/45 bg-critical/10 text-critical", label: "Failed" },
};

export function RunStateChip({ state, terse = false }: { state: RunState; terse?: boolean }) {
  const s = RUN_STYLE[state];
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] ${s.cls}`}
      title={state === "no_data" ? "Terminal and legitimate: the source returned nothing about this employer." : undefined}
    >
      {s.label}
      {state === "no_data" && !terse ? (
        <span className="ml-1 font-normal normal-case tracking-normal opacity-80">terminal</span>
      ) : null}
    </span>
  );
}

export function runStateRail(state: RunState): string {
  switch (state) {
    case "failed":
      return "bg-critical";
    case "no_data":
      return "bg-low";
    case "ok":
      return "bg-good";
    case "running":
      return "bg-accent";
    default:
      return "bg-rule";
  }
}
