import type { Severity } from "@/contracts/evidence";

/**
 * Class strings are written out in full rather than composed, because Tailwind
 * scans source text and a template-built class name silently does not exist.
 */
const STYLE: Readonly<Record<Severity, { chip: string; rail: string; label: string }>> = {
  critical: { chip: "border-critical/40 bg-critical/10 text-critical", rail: "bg-critical", label: "Critical" },
  high: { chip: "border-high/40 bg-high/10 text-high", rail: "bg-high", label: "High" },
  medium: { chip: "border-medium/40 bg-medium/10 text-medium", rail: "bg-medium", label: "Medium" },
  low: { chip: "border-low/40 bg-low/10 text-low", rail: "bg-low", label: "Low" },
  good: { chip: "border-good/40 bg-good/10 text-good", rail: "bg-good", label: "In your favour" },
};

export function severityRail(severity: Severity): string {
  return STYLE[severity].rail;
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const s = STYLE[severity];
  return (
    <span
      className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] ${s.chip}`}
    >
      {s.label}
    </span>
  );
}
