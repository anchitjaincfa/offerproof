"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { SlaBand } from "@/demo/operator/engagements";
import type { EngagementState } from "@/demo/operator/types";
import { SlaBadge } from "./SlaBadge";
import { StateChip } from "./StateChip";
import { ScrollX } from "./primitives";

/**
 * The operator's home screen.
 *
 * Row shape is declared here rather than imported from the fixture layer: this
 * is a client component and the derivation module reaches for `node:crypto`.
 * Everything below is a string, a number or a boolean — `Money.micros` is a
 * bigint and was formatted on the server before it got here.
 */
export interface QueueTableRow {
  readonly id: string;
  readonly employerName: string;
  readonly roleTitle: string;
  readonly level: string | null;
  readonly locationLabel: string;
  readonly candidateRef: string;
  readonly state: EngagementState;
  readonly operator: string | null;
  readonly slaBand: SlaBand;
  readonly slaLabel: string;
  readonly slaNote: string | null;
  readonly elapsedFraction: number;
  readonly agentCostText: string;
  readonly runCount: number;
  readonly failedRunCount: number;
  readonly noDataRunCount: number;
  readonly hasDraft: boolean;
}

const STATE_ORDER: readonly EngagementState[] = [
  "intake",
  "researching",
  "drafted",
  "coach_review",
  "delivered",
  "negotiating",
  "closed",
];

const STATE_LABEL: Readonly<Record<EngagementState, string>> = {
  intake: "Intake",
  researching: "Researching",
  drafted: "Drafted",
  coach_review: "Coach review",
  delivered: "Delivered",
  negotiating: "Negotiating",
  closed: "Closed",
};

export function QueueTable({ rows }: { rows: readonly QueueTableRow[] }) {
  const [selected, setSelected] = useState<ReadonlySet<EngagementState>>(new Set());
  const [liveOnly, setLiveOnly] = useState(false);

  const counts = useMemo(() => {
    const m = new Map<EngagementState, number>();
    for (const r of rows) m.set(r.state, (m.get(r.state) ?? 0) + 1);
    return m;
  }, [rows]);

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        if (selected.size > 0 && !selected.has(r.state)) return false;
        if (liveOnly && r.slaBand === "stopped") return false;
        return true;
      }),
    [rows, selected, liveOnly],
  );

  function toggle(s: EngagementState) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-rule px-5 py-3.5 print:hidden">
        <span id="queue-filter-label" className="mr-1 text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">
          Filter by state
        </span>
        <div role="group" aria-labelledby="queue-filter-label" className="flex flex-wrap gap-1.5">
          {STATE_ORDER.map((s) => {
            const on = selected.has(s);
            const n = counts.get(s) ?? 0;
            return (
              <button
                key={s}
                type="button"
                onClick={() => toggle(s)}
                aria-pressed={on}
                disabled={n === 0}
                title={n === 0 ? `No engagement is in ${STATE_LABEL[s]}.` : undefined}
                className={`tnum rounded-sm border px-2 py-1 text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  n === 0
                    ? "cursor-not-allowed border-rule bg-paper text-ink-faint/60"
                    : on
                      ? "border-accent bg-accent-soft font-medium text-accent-ink"
                      : "border-rule bg-paper-raised text-ink-soft hover:bg-paper-sunken"
                }`}
              >
                {STATE_LABEL[s]} <span className="opacity-70">{n}</span>
              </button>
            );
          })}
        </div>

        <label className="ml-auto inline-flex cursor-pointer items-center gap-2 text-[12px] text-ink-soft">
          <input
            type="checkbox"
            checked={liveOnly}
            onChange={(e) => setLiveOnly(e.target.checked)}
            className="h-3.5 w-3.5 accent-[var(--accent)]"
          />
          Clock still running
        </label>

        {selected.size > 0 || liveOnly ? (
          <button
            type="button"
            onClick={() => {
              setSelected(new Set());
              setLiveOnly(false);
            }}
            className="rounded-sm px-2 py-1 text-[11px] text-ink-faint underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Clear
          </button>
        ) : null}
      </div>

      <ScrollX label="SLA queue">
        <table className="w-full min-w-[62rem] border-collapse text-left">
          <caption className="sr-only">
            Engagements sorted by time to breach against the 48-hour promise.
          </caption>
          <thead>
            <tr className="border-b border-rule text-[10px] uppercase tracking-[0.12em] text-ink-faint">
              <th scope="col" className="px-5 py-2.5 font-medium">Engagement</th>
              <th scope="col" className="px-5 py-2.5 font-medium">Employer</th>
              <th scope="col" className="px-5 py-2.5 font-medium">Role</th>
              <th scope="col" className="px-5 py-2.5 font-medium">State</th>
              <th scope="col" className="px-5 py-2.5 font-medium">Operator</th>
              <th scope="col" className="px-5 py-2.5 font-medium">Time remaining</th>
              <th scope="col" className="px-5 py-2.5 text-right font-medium">Agent spend</th>
              <th scope="col" className="px-5 py-2.5 font-medium">Open</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {filtered.map((r) => (
              <tr
                key={r.id}
                className={`align-top transition-colors hover:bg-paper-sunken/60 ${
                  r.slaBand === "breached" ? "bg-critical/6" : ""
                }`}
              >
                <th scope="row" className="px-5 py-4 font-normal">
                  <Link
                    href={`/ops/runs/${r.id}`}
                    className="font-mono text-[12px] font-medium text-ink underline decoration-rule underline-offset-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {r.id}
                  </Link>
                  <p className="mt-1 text-[11px] text-ink-faint">{r.candidateRef}</p>
                </th>
                <td className="px-5 py-4">
                  <p className="text-[13px] font-medium text-ink">{r.employerName}</p>
                  <p className="mt-0.5 text-[11px] text-ink-faint">{r.locationLabel}</p>
                </td>
                <td className="px-5 py-4">
                  <p className="text-[13px] text-ink">{r.roleTitle}</p>
                  {r.level ? <p className="tnum mt-0.5 text-[11px] text-ink-faint">{r.level}</p> : null}
                </td>
                <td className="px-5 py-4">
                  <StateChip state={r.state} />
                  <p className="tnum mt-1.5 text-[11px] text-ink-faint">
                    {r.runCount} runs
                    {r.failedRunCount > 0 ? <span className="text-critical"> · {r.failedRunCount} failed</span> : null}
                    {r.noDataRunCount > 0 ? <span className="text-low"> · {r.noDataRunCount} no data</span> : null}
                  </p>
                </td>
                <td className="px-5 py-4">
                  {r.operator ? (
                    <span className="text-[13px] text-ink">{r.operator}</span>
                  ) : (
                    <span className="inline-flex items-center rounded-sm border border-critical/45 bg-critical/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-critical">
                      Unassigned
                    </span>
                  )}
                </td>
                <td className="px-5 py-4">
                  <SlaBadge band={r.slaBand} label={r.slaLabel} note={r.slaNote} elapsedFraction={r.elapsedFraction} />
                </td>
                <td className="tnum px-5 py-4 text-right text-[13px] text-ink">{r.agentCostText}</td>
                <td className="px-5 py-4">
                  <div className="flex flex-col gap-1 text-[12px]">
                    <Link
                      href={`/ops/runs/${r.id}`}
                      className="text-accent underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      Runs
                    </Link>
                    <Link
                      href={`/ops/brief/${r.id}`}
                      className={
                        r.hasDraft
                          ? "text-accent underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          : "text-ink-faint underline decoration-rule underline-offset-2 hover:text-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      }
                    >
                      Brief{r.hasDraft ? "" : " (none yet)"}
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>

      {filtered.length === 0 ? (
        <p className="px-5 py-10 text-center text-[13px] text-ink-faint">
          No engagement matches this filter. Clear it to see all {rows.length}.
        </p>
      ) : (
        <p className="tnum border-t border-rule px-5 py-3 text-[11px] text-ink-faint">
          Showing {filtered.length} of {rows.length} engagements.
        </p>
      )}
    </div>
  );
}
