"use client";

import { useId, useState } from "react";

export type FieldOrigin = "parser" | "user" | "default";

/**
 * Every parsed field is human-correctable, and shows where its value came from.
 *
 * The rule that matters: a field the parser could not read renders EMPTY and says
 * so. It never renders a guess. A plausible wrong number that the reader skims
 * past is the most expensive thing this form could produce, so the ambiguous
 * state is loud and the field is blank until a person fills it.
 */
export function FieldWithProvenance({
  label,
  help,
  initialValue,
  origin: initialOrigin,
  confidence,
  unreadable = false,
  prefix,
  suffix,
  type = "text",
  placeholder,
  onValueChange,
}: {
  label: string;
  help?: string;
  initialValue?: string;
  origin: FieldOrigin;
  confidence: number | null;
  unreadable?: boolean;
  prefix?: string;
  suffix?: string;
  type?: "text" | "number" | "datetime-local" | "date";
  placeholder?: string;
  onValueChange?: (v: string) => void;
}) {
  const id = useId();
  const [value, setValue] = useState(unreadable ? "" : (initialValue ?? ""));
  const [origin, setOrigin] = useState<FieldOrigin>(unreadable ? "default" : initialOrigin);
  const noteId = `${id}-note`;

  function change(v: string) {
    setValue(v);
    setOrigin("user");
    onValueChange?.(v);
  }

  const needsYou = unreadable || (origin === "default" && value === "");

  return (
    <div
      className={`rounded-md border p-4 transition-colors ${
        needsYou ? "border-high/45 bg-high/[0.05]" : "border-rule bg-paper-raised"
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        <OriginChip origin={origin} confidence={origin === "user" ? null : confidence} />
      </div>

      <div
        className={`flex items-center rounded-sm border bg-paper px-2.5 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent ${
          needsYou ? "border-high/50" : "border-rule"
        }`}
      >
        {prefix ? <span className="tnum mr-1 shrink-0 text-sm text-ink-faint">{prefix}</span> : null}
        <input
          id={id}
          type={type}
          value={value}
          placeholder={needsYou ? "" : placeholder}
          aria-describedby={noteId}
          aria-invalid={needsYou || undefined}
          onChange={(e) => change(e.target.value)}
          className="tnum w-full bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink-faint"
        />
        {suffix ? <span className="ml-1 shrink-0 text-sm text-ink-faint">{suffix}</span> : null}
      </div>

      <p id={noteId} className="mt-2 text-xs leading-relaxed text-ink-soft">
        {needsYou ? (
          <span className="font-medium text-high">
            We couldn’t read this — please fill it in. We would rather leave it blank than guess.
          </span>
        ) : (
          help
        )}
      </p>
    </div>
  );
}

function OriginChip({ origin, confidence }: { origin: FieldOrigin; confidence: number | null }) {
  if (origin === "user") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-accent/35 bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.12em] text-accent-ink">
        Set by you
      </span>
    );
  }
  if (origin === "default") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-sm border border-high/40 bg-high/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.12em] text-high">
        Needs you
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-sm border border-rule bg-paper-sunken px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.12em] text-ink-faint">
      Read from the letter
      {confidence !== null ? <ConfidencePips value={confidence} /> : null}
    </span>
  );
}

/**
 * Field-level confidence, at the size the decision deserves. Four pips, not a
 * percentage: at this scale a reader is triaging which fields to re-check, and a
 * two-decimal number implies a precision the parser does not have.
 */
function ConfidencePips({ value }: { value: number }) {
  const filled = Math.max(1, Math.min(4, Math.ceil(value * 4)));
  const tone = value >= 0.9 ? "bg-good" : value >= 0.75 ? "bg-medium" : "bg-high";
  return (
    <span
      className="ml-0.5 inline-flex items-center gap-[2px]"
      title={`parser confidence ${(value * 100).toFixed(0)}%`}
      aria-label={`Parser confidence ${(value * 100).toFixed(0)} percent`}
    >
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={`h-2 w-[3px] rounded-[1px] ${i < filled ? tone : "bg-rule"}`} />
      ))}
    </span>
  );
}
