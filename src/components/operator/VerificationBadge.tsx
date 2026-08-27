import type { VerificationLevel } from "@/demo/operator/types";

/**
 * THREE LEVELS, THREE TREATMENTS, NEVER BLURRED.
 *
 * An outcome ledger is worth exactly as much as its weakest verification level,
 * so the UI is built to make the three impossible to mistake for one another:
 * different colour, different border weight, different mark, and a different
 * word. A reader skimming the table must be able to see which rows are claims
 * and which rows are evidence without reading the note.
 */
const STYLE: Readonly<
  Record<VerificationLevel, { chip: string; label: string; rail: string; rank: string }>
> = {
  self_reported: {
    chip: "border-dashed border-2 border-medium/60 bg-transparent text-medium",
    label: "Self-reported",
    rail: "bg-medium",
    rank: "weakest",
  },
  document_supported: {
    chip: "border border-low/50 bg-low/10 text-low",
    label: "Document-supported",
    rail: "bg-low",
    rank: "partial",
  },
  operator_verified: {
    chip: "border border-good/50 bg-good/12 text-good",
    label: "Operator-verified",
    rail: "bg-good",
    rank: "strongest",
  },
};

export function verificationRail(level: VerificationLevel): string {
  return STYLE[level].rail;
}

export function VerificationBadge({ level, showRank = false }: { level: VerificationLevel; showRank?: boolean }) {
  const s = STYLE[level];
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] ${s.chip}`}
    >
      <Mark level={level} />
      {s.label}
      {showRank ? <span className="font-normal normal-case tracking-normal opacity-75">{s.rank}</span> : null}
    </span>
  );
}

function Mark({ level }: { level: VerificationLevel }) {
  if (level === "operator_verified") {
    return (
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0">
        <circle cx="5" cy="5" r="4.2" fill="none" stroke="currentColor" strokeWidth="1" />
        <path d="M2.8 5.2 L4.3 6.7 L7.2 3.4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (level === "document_supported") {
    return (
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0">
        <path d="M2.4 1.2 h3.6 l1.6 1.6 v6 h-5.2 z" fill="none" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
        <path d="M3.6 5.2 h2.8 M3.6 6.8 h2.2" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0">
      <path d="M5 1.3 L9 8.4 H1 Z" fill="none" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
      <path d="M5 3.9 v2 M5 6.9 v0.01" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}
