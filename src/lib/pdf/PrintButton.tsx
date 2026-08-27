"use client";

/**
 * The whole of "PDF export".
 *
 * `window.print()` against the print stylesheet, and nothing else. No PDF
 * library is available to this console and none is wanted: the browser renders
 * the exact DOM the operator just reviewed, whereas a bundled engine would be a
 * second renderer capable of disagreeing with the screen about what was
 * approved.
 */
export function PrintButton({
  label = "Print / save as PDF",
  hint,
}: {
  label?: string;
  hint?: string;
}) {
  return (
    <span className="inline-flex flex-col items-end gap-1 print:hidden">
      <button
        type="button"
        onClick={() => window.print()}
        className="rounded-md border border-rule bg-paper-raised px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-paper-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="inline-flex items-center gap-2">
          <svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true">
            <path d="M3.4 4.6 V1.6 h6.2 v3" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
            <rect x="1.4" y="4.6" width="10.2" height="4.6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.1" />
            <path d="M3.4 8.2 h6.2 v3.2 H3.4 z" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
          </svg>
          {label}
        </span>
      </button>
      {hint ? <span className="max-w-xs text-right text-[11px] leading-relaxed text-ink-faint">{hint}</span> : null}
    </span>
  );
}
