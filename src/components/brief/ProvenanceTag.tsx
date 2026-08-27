import type { ProvenanceClass } from "@/contracts/evidence";

/**
 * Two provenance treatments, and they must never look alike.
 *
 *   simulated   → the `sim` tokens, a hatched marker, always visible
 *   public_real → normal treatment, and it is only ever allowed to appear
 *                 next to a source name, a quoted passage and a date
 *
 * If a reader cannot tell in a glance which half of the page is invented,
 * the page is dishonest no matter what the footnotes say.
 */
const LABEL: Readonly<Record<ProvenanceClass, string>> = {
  simulated: "Simulated",
  public_real: "Public record",
  user_supplied: "From you",
};

export function ProvenanceTag({
  provenance,
  detail,
  className = "",
}: {
  provenance: ProvenanceClass;
  detail?: string;
  className?: string;
}) {
  const shared =
    "inline-flex items-center gap-1.5 rounded-sm border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.12em] whitespace-nowrap";

  if (provenance === "simulated") {
    return (
      <span className={`${shared} border-sim/40 bg-sim-soft text-sim ${className}`}>
        <SimMark />
        {LABEL.simulated}
        {detail ? <span className="font-normal normal-case tracking-normal opacity-80">· {detail}</span> : null}
      </span>
    );
  }

  if (provenance === "user_supplied") {
    return (
      <span className={`${shared} border-rule bg-paper-sunken text-ink-faint ${className}`}>
        {LABEL.user_supplied}
        {detail ? <span className="font-normal normal-case tracking-normal">· {detail}</span> : null}
      </span>
    );
  }

  return (
    <span className={`${shared} border-accent/35 bg-accent-soft text-accent-ink ${className}`}>
      <CheckMark />
      {LABEL.public_real}
      {detail ? <span className="font-normal normal-case tracking-normal opacity-90">· {detail}</span> : null}
    </span>
  );
}

function SimMark() {
  return (
    <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true" className="shrink-0">
      <defs>
        <pattern id="op-sim-hatch" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="3" stroke="currentColor" strokeWidth="1.4" />
        </pattern>
      </defs>
      <rect x="0.5" y="0.5" width="8" height="8" rx="1" fill="url(#op-sim-hatch)" stroke="currentColor" strokeWidth="0.9" />
    </svg>
  );
}

function CheckMark() {
  return (
    <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true" className="shrink-0">
      <path d="M1 4.8 L3.4 7.2 L8 1.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The permanent banner. It is sticky, it does not dismiss, and it names the
 * retrieval date, because "real" without a date is a claim we cannot keep.
 */
export function ProvenanceBanner({ text }: { text: string }) {
  return (
    <div
      role="note"
      className="sticky top-0 z-30 border-b border-sim/30 bg-sim-soft/95 backdrop-blur-sm print:static print:bg-transparent"
    >
      <div className="mx-auto flex max-w-5xl items-start gap-2.5 px-6 py-2.5">
        <span className="mt-0.5 text-sim">
          <SimMark />
        </span>
        <p className="text-xs leading-relaxed text-sim">
          <span className="font-semibold">{text}</span>{" "}
          <span className="opacity-80">
            Nothing on this page describes a real candidate or a real offer. Everything attributed to the
            employer is quoted from a filing you can open.
          </span>
        </p>
      </div>
    </div>
  );
}
