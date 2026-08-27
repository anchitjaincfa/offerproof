/**
 * Cost against the $299 price, as a bar.
 *
 * The bar is scaled to the PRICE, not to the largest row, so a row that overruns
 * the price visibly overruns the bar. Underwater has to be seen, not inferred
 * from a minus sign three columns to the right.
 */
export interface CostSegment {
  readonly key: "llm" | "retrieval" | "coach";
  readonly label: string;
  /** Share of the price this segment consumes, 0..n. Values above 1 overflow. */
  readonly fraction: number;
  readonly text: string;
}

const SEGMENT_FILL: Readonly<Record<CostSegment["key"], string>> = {
  llm: "bg-accent",
  retrieval: "bg-low",
  coach: "bg-medium",
};

export function CostBar({
  segments,
  underwater,
  priceText,
  ariaLabel,
}: {
  segments: readonly CostSegment[];
  underwater: boolean;
  priceText: string;
  ariaLabel: string;
}) {
  const total = segments.reduce((a, s) => a + s.fraction, 0);
  // Above the price the whole bar is compressed so the overrun stays visible.
  const scale = total > 1 ? 1 / total : 1;
  return (
    <div className="min-w-[11rem]">
      <div
        className={`relative h-2.5 w-full overflow-hidden rounded-sm bg-paper-sunken ring-1 ${underwater ? "ring-critical/50" : "ring-rule"}`}
        role="img"
        aria-label={ariaLabel}
      >
        <span className="absolute inset-0 flex">
          {segments.map((s) => (
            <span
              key={s.key}
              className={`block h-full ${SEGMENT_FILL[s.key]}`}
              style={{ width: `${Math.max(0, s.fraction * scale) * 100}%` }}
            />
          ))}
        </span>
        {total > 1 ? (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 w-px bg-critical"
            style={{ left: `${scale * 100}%` }}
          />
        ) : null}
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[10px] text-ink-faint">
        {segments.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1">
            <span aria-hidden="true" className={`inline-block h-1.5 w-1.5 rounded-[1px] ${SEGMENT_FILL[s.key]}`} />
            <span className="uppercase tracking-[0.1em]">{s.label}</span>
            <span className="tnum text-ink-soft">{s.text}</span>
          </span>
        ))}
        <span className="tnum ml-auto">
          {underwater ? "overruns " : "of "}
          {priceText}
        </span>
      </div>
    </div>
  );
}

export function UnderwaterFlag({ marginText }: { marginText: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-sm border border-critical/50 bg-critical/12 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-critical">
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0">
        <path d="M5 1.3 L9 8.4 H1 Z" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
        <path d="M5 3.9 v2 M5 6.9 v0.01" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
      Underwater
      <span className="tnum font-normal normal-case tracking-normal">{marginText}</span>
    </span>
  );
}
