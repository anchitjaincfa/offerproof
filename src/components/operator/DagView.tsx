import type { AgentKey, DagNode, RunState } from "@/demo/operator/types";
import { ScrollX } from "./primitives";

/**
 * The run graph, drawn with inline SVG. No chart library, no icon set.
 *
 * The one thing this drawing exists to communicate: `no_data` is a TERMINAL and
 * LEGITIMATE outcome. A graph that paints an unavailable source the same red as
 * a crashed step teaches an operator to ignore red, which is the opposite of
 * what a triage surface is for. So `no_data` gets the neutral slate treatment
 * and a solid border, `failed` gets critical and a doubled border, and the
 * legend says both in words.
 *
 * Colours come from the design tokens via `var(--…)`, so the graph follows the
 * viewer's theme rather than carrying its own palette.
 */

const COL_W = 178;
const ROW_H = 68;
const NODE_W = 150;
const NODE_H = 48;
const PAD = 10;

const STATE_PAINT: Readonly<Record<RunState, { stroke: string; fill: string; dash: string; width: number; label: string }>> = {
  queued: { stroke: "var(--rule)", fill: "var(--paper-sunken)", dash: "3 3", width: 1, label: "queued" },
  running: { stroke: "var(--accent)", fill: "var(--accent-soft)", dash: "4 3", width: 1.5, label: "running" },
  ok: { stroke: "var(--sev-good)", fill: "var(--paper-raised)", dash: "", width: 1.5, label: "ok" },
  no_data: { stroke: "var(--sev-low)", fill: "var(--paper-raised)", dash: "", width: 1.5, label: "no data" },
  failed: { stroke: "var(--sev-critical)", fill: "var(--paper-raised)", dash: "", width: 3, label: "failed" },
};

export interface DagViewProps {
  readonly nodes: readonly DagNode[];
  readonly edges: readonly { readonly from: AgentKey; readonly to: AgentKey }[];
  readonly states: Readonly<Record<string, RunState>>;
  readonly titleId: string;
}

export function DagView({ nodes, edges, states, titleId }: DagViewProps) {
  const maxCol = Math.max(...nodes.map((n) => n.col));
  const maxRow = Math.max(...nodes.map((n) => n.row));
  const width = maxCol * COL_W + NODE_W + PAD * 2;
  const height = maxRow * ROW_H + NODE_H + PAD * 2;

  const at = (n: DagNode) => ({ x: PAD + n.col * COL_W, y: PAD + n.row * ROW_H });
  const byKey = new Map(nodes.map((n) => [n.agentKey, n]));

  return (
    <div>
      <ScrollX label="Agent run graph">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          role="img"
          aria-labelledby={titleId}
          className="max-w-none"
        >
          <title id={titleId}>
            Run graph. Nine agent steps; each node is outlined in the colour of its terminal state.
          </title>
          <g>
            {edges.map((e) => {
              const from = byKey.get(e.from);
              const to = byKey.get(e.to);
              if (!from || !to) return null;
              const a = at(from);
              const b = at(to);
              const x1 = a.x + NODE_W;
              const y1 = a.y + NODE_H / 2;
              const x2 = b.x;
              const y2 = b.y + NODE_H / 2;
              const mid = (x1 + x2) / 2;
              const upstreamDone = states[e.from] === "ok" || states[e.from] === "no_data";
              return (
                <path
                  key={`${e.from}-${e.to}`}
                  d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke="var(--rule)"
                  strokeWidth={upstreamDone ? 1.4 : 1}
                  strokeDasharray={upstreamDone ? "" : "3 4"}
                />
              );
            })}
          </g>
          <g>
            {nodes.map((n) => {
              const p = at(n);
              const state = states[n.agentKey] ?? "queued";
              const paint = STATE_PAINT[state];
              return (
                <g key={n.agentKey}>
                  <rect
                    x={p.x}
                    y={p.y}
                    width={NODE_W}
                    height={NODE_H}
                    rx={5}
                    fill={paint.fill}
                    stroke={paint.stroke}
                    strokeWidth={paint.width}
                    strokeDasharray={paint.dash}
                  />
                  <text
                    x={p.x + 11}
                    y={p.y + 19}
                    fill="var(--ink)"
                    fontSize="11.5"
                    fontWeight="600"
                    fontFamily="var(--font-sans)"
                  >
                    {n.label}
                  </text>
                  <text
                    x={p.x + 11}
                    y={p.y + 34}
                    fill={state === "failed" ? "var(--sev-critical)" : "var(--ink-faint)"}
                    fontSize="10"
                    fontFamily="var(--font-mono)"
                  >
                    {paint.label}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
      </ScrollX>

      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-ink-soft">
        <LegendItem colour="var(--sev-good)" label="ok" note="produced data" />
        <LegendItem colour="var(--sev-low)" label="no data" note="terminal, and correct — the source had nothing" />
        <LegendItem colour="var(--sev-critical)" label="failed" note="the step did not answer" width={3} />
        <LegendItem colour="var(--accent)" label="running" note="in flight" dash="4 3" />
        <LegendItem colour="var(--rule)" label="queued" note="not started" dash="3 3" />
      </ul>
    </div>
  );
}

function LegendItem({
  colour,
  label,
  note,
  dash = "",
  width = 1.5,
}: {
  colour: string;
  label: string;
  note: string;
  dash?: string;
  width?: number;
}) {
  return (
    <li className="inline-flex items-center gap-2">
      <svg width="18" height="12" aria-hidden="true" className="shrink-0">
        <rect x="0.8" y="0.8" width="16.4" height="10.4" rx="2.5" fill="var(--paper-raised)" stroke={colour} strokeWidth={width} strokeDasharray={dash} />
      </svg>
      <span className="font-medium text-ink">{label}</span>
      <span className="text-ink-faint">{note}</span>
    </li>
  );
}
