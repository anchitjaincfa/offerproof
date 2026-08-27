/**
 * A money movement, already formatted.
 *
 * `Money.micros` is a bigint: it cannot be a client prop and `JSON.stringify`
 * throws on it. Every figure reaching this component was formatted on the server
 * with `formatUSD` (or the console's exact micro formatter) and travels as a
 * string. Nothing here reconstructs a number, and nothing here does arithmetic.
 */
export type Direction = "up" | "down" | "flat" | "unknown";

export function MoneyDelta({
  deltaText,
  direction,
  size = "sm",
}: {
  deltaText: string;
  direction: Direction;
  size?: "sm" | "lg";
}) {
  const tone =
    direction === "up"
      ? "text-good"
      : direction === "down"
        ? "text-critical"
        : direction === "flat"
          ? "text-ink-faint"
          : "text-ink-faint";
  const type = size === "lg" ? "text-[15px]" : "text-[13px]";
  return (
    <span className={`tnum inline-flex items-center gap-1 font-semibold ${tone} ${type}`}>
      <Arrow direction={direction} />
      {deltaText}
    </span>
  );
}

function Arrow({ direction }: { direction: Direction }) {
  if (direction === "unknown") {
    return (
      <span aria-hidden="true" className="text-[10px] opacity-70">
        ?
      </span>
    );
  }
  if (direction === "flat") {
    return (
      <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true" className="shrink-0">
        <path d="M1 4.5 h7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  const up = direction === "up";
  return (
    <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true" className="shrink-0">
      <path
        d={up ? "M4.5 8 V1.4 M1.6 4.2 L4.5 1.3 L7.4 4.2" : "M4.5 1 V7.6 M1.6 4.8 L4.5 7.7 L7.4 4.8"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** original -> counter -> response -> final, on one line, as a walk. */
export function MoneyWalk({
  steps,
}: {
  steps: readonly { readonly label: string; readonly text: string | null }[];
}) {
  return (
    <ol className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      {steps.map((s, i) => (
        <li key={s.label} className="flex items-baseline gap-2">
          {i > 0 ? (
            <span aria-hidden="true" className="text-ink-faint">
              &rarr;
            </span>
          ) : null}
          <span className="inline-flex flex-col">
            <span className="text-[9px] uppercase tracking-[0.12em] text-ink-faint">{s.label}</span>
            <span className={`tnum text-[13px] ${s.text ? "text-ink" : "italic text-ink-faint"}`}>
              {s.text ?? "not in writing"}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
