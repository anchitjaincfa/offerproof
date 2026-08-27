/**
 * Two meters that must never be merged, and therefore must not look alike.
 *
 * A hard ask on thin evidence and a hard ask on strong evidence are different
 * situations, and averaging them into one "confidence" score is the single most
 * dishonest thing a product like this could do. So they are drawn with different
 * geometry: evidence is a segmented bar (how much do we know), aggressiveness is
 * a needle on a fixed track (how hard are we asking). You cannot mistake one for
 * the other even at a glance.
 */

const SEGMENTS = 10;

export function EvidenceConfidenceMeter({ value, note }: { value: number; note?: string }) {
  const v = clamp(value);
  const filled = Math.round(v * SEGMENTS);
  const band = v >= 0.75 ? "Strong" : v >= 0.5 ? "Moderate" : v >= 0.3 ? "Thin" : "Very thin";

  return (
    <section className="rounded-md border border-rule bg-paper-raised p-5">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Evidence confidence</h3>
        <span className="tnum text-sm font-medium text-ink">{(v * 100).toFixed(0)}%</span>
      </div>
      <p className="mb-3 text-xs text-ink-faint">How well the public record actually supports this ask.</p>

      <div
        className="flex gap-1"
        role="meter"
        aria-valuenow={Math.round(v * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Evidence confidence"
      >
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <span
            key={i}
            className={`h-6 flex-1 rounded-[2px] ${i < filled ? "bg-accent" : "bg-paper-sunken ring-1 ring-inset ring-rule"}`}
          />
        ))}
      </div>

      <p className="mt-3 text-sm leading-relaxed text-ink-soft">
        <span className="font-medium text-ink">{band}.</span> {note}
      </p>
    </section>
  );
}

export function PolicyAggressivenessMeter({ value, note }: { value: number; note?: string }) {
  const v = clamp(value);
  const theta = (1 - v) * Math.PI;
  const cx = 60;
  const cy = 56;
  const r = 42;
  const nx = cx + r * Math.cos(theta);
  const ny = cy - r * Math.sin(theta);
  const band = v >= 0.75 ? "Hard" : v >= 0.4 ? "Even" : "Gentle";

  return (
    <section className="rounded-md border border-rule bg-paper-raised p-5">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-soft">Policy aggressiveness</h3>
        <span className="tnum text-sm font-medium text-ink">{(v * 100).toFixed(0)}%</span>
      </div>
      <p className="mb-2 text-xs text-ink-faint">How hard this policy asks. A choice you made, not a fact we found.</p>

      <div className="flex items-center gap-4">
        <svg
          viewBox="0 0 120 64"
          className="h-16 w-[120px] shrink-0"
          role="meter"
          aria-valuenow={Math.round(v * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Policy aggressiveness"
        >
          <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" className="stroke-rule" strokeWidth="8" strokeLinecap="round" />
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${nx} ${ny}`}
            fill="none"
            className="stroke-ink"
            strokeWidth="8"
            strokeLinecap="round"
          />
          {[0, 0.5, 1].map((t) => {
            const a = (1 - t) * Math.PI;
            return (
              <line
                key={t}
                x1={cx + (r + 6) * Math.cos(a)}
                y1={cy - (r + 6) * Math.sin(a)}
                x2={cx + (r + 10) * Math.cos(a)}
                y2={cy - (r + 10) * Math.sin(a)}
                className="stroke-ink-faint"
                strokeWidth="1.5"
              />
            );
          })}
          <line x1={cx} y1={cy} x2={nx} y2={ny} className="stroke-ink" strokeWidth="2" strokeLinecap="round" />
          <circle cx={cx} cy={cy} r="3.5" className="fill-ink" />
        </svg>
        <div>
          <div className="font-display text-2xl leading-none tracking-tight">{band}</div>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{note}</p>
        </div>
      </div>
    </section>
  );
}

function clamp(n: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}
