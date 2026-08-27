import type { ReactNode } from "react";

/**
 * The one shape the five operator surfaces share that is not already in
 * `components/operator/primitives`: a headline number with the sentence that
 * makes it mean something. A number on this console never appears without one.
 */
export function StatTile({
  label,
  value,
  note,
  tone = "ink",
}: {
  label: string;
  value: string;
  note: ReactNode;
  tone?: "ink" | "critical" | "high" | "good" | "medium" | "low";
}) {
  const valueTone =
    tone === "critical"
      ? "text-critical"
      : tone === "high"
        ? "text-high"
        : tone === "good"
          ? "text-good"
          : tone === "medium"
            ? "text-medium"
            : tone === "low"
              ? "text-low"
              : "text-ink";
  return (
    <div className="rounded-lg border border-rule bg-paper-raised px-4 py-3.5">
      <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">{label}</p>
      <p className={`tnum mt-1.5 font-display text-3xl leading-none tracking-tight ${valueTone}`}>{value}</p>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">{note}</p>
    </div>
  );
}

/** A short label/value pair used inside dense headers. */
export function MetaItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className="text-[10px] uppercase tracking-[0.12em] text-ink-faint">{label}</span>
      <span className="tnum text-[12px] text-ink-soft">{children}</span>
    </span>
  );
}
