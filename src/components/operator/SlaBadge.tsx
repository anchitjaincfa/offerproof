import type { SlaBand } from "@/demo/operator/engagements";

/**
 * The 48-hour promise, rendered so the queue triages itself.
 *
 *   breached    the promise is already broken
 *   critical    under 6 hours
 *   warning     under 18 hours
 *   comfortable everything else
 *   stopped     delivered; the clock is no longer running
 *
 * The band is computed against a FIXED console clock, not `Date.now()` — a
 * server-rendered countdown built on the real clock hydrates to a different
 * string than it rendered. The queue page says so on the page.
 */
const STYLE: Readonly<Record<SlaBand, { chip: string; bar: string; label: string }>> = {
  breached: { chip: "border-critical/50 bg-critical/12 text-critical", bar: "bg-critical", label: "Breached" },
  critical: { chip: "border-critical/50 bg-critical/12 text-critical", bar: "bg-critical", label: "Under 6h" },
  warning: { chip: "border-high/45 bg-high/12 text-high", bar: "bg-high", label: "Under 18h" },
  comfortable: { chip: "border-rule bg-paper-sunken text-ink-soft", bar: "bg-low", label: "On track" },
  stopped: { chip: "border-rule bg-paper-sunken text-ink-faint", bar: "bg-rule", label: "Clock stopped" },
};

export function slaBar(band: SlaBand): string {
  return STYLE[band].bar;
}

export function SlaBadge({
  band,
  label,
  note,
  elapsedFraction,
}: {
  band: SlaBand;
  /** "3h 25m left", "50m over", "Delivered in 35h 30m" */
  label: string;
  note?: string | null;
  elapsedFraction?: number;
}) {
  const s = STYLE[band];
  const pct = Math.round(Math.max(0, Math.min(1, elapsedFraction ?? 0)) * 100);
  return (
    <div className="min-w-[9.5rem]">
      <div className="flex items-baseline gap-2">
        <span className={`tnum whitespace-nowrap text-[13px] font-semibold ${band === "stopped" ? "text-ink-soft" : ""}`}>
          {label}
        </span>
        <span className={`inline-flex items-center rounded-sm border px-1 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] ${s.chip}`}>
          {s.label}
        </span>
      </div>
      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-rule" role="presentation">
        <span className={`block h-full ${s.bar}`} style={{ width: `${pct}%` }} />
      </div>
      {note ? <p className="tnum mt-1 text-[11px] text-ink-faint">{note}</p> : null}
      <span className="sr-only">{`${pct}% of the 48-hour window consumed.`}</span>
    </div>
  );
}
