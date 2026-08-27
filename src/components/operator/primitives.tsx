/**
 * Shared shapes for the operator console. Nothing here knows about data — the
 * console is an information surface and these are its typographic building
 * blocks, kept in one place so five pages cannot drift into five looks.
 *
 * Every class string is written out in full. Tailwind scans source text, so a
 * template-composed class name silently does not exist.
 */
import type { ReactNode } from "react";

export function Panel({
  title,
  subtitle,
  right,
  children,
  className = "",
}: {
  title?: string;
  subtitle?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-lg border border-rule bg-paper-raised ${className}`}>
      {title ? (
        <header className="flex flex-wrap items-baseline justify-between gap-3 border-b border-rule px-5 py-3.5">
          <div>
            <h2 className="text-[13px] font-semibold tracking-tight text-ink">{title}</h2>
            {subtitle ? <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-faint">{subtitle}</p> : null}
          </div>
          {right ? <div className="shrink-0">{right}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-accent">{children}</p>
  );
}

export function PageHeading({
  eyebrow,
  title,
  lede,
  right,
}: {
  eyebrow: string;
  title: string;
  lede: ReactNode;
  right?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-6 border-b border-rule pb-7">
      <div className="min-w-0">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1 className="mt-2.5 font-display text-4xl leading-[1.08] tracking-tight">{title}</h1>
        <div className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft">{lede}</div>
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </header>
  );
}

/**
 * The standing disclosure. This deployment has no database and no model key, and
 * every surface says so in the same words rather than each inventing its own
 * hedge.
 */
export function FixtureNote({ children }: { children: ReactNode }) {
  return (
    <div
      role="note"
      className="rounded-md border border-sim/35 bg-sim-soft px-4 py-3 text-xs leading-relaxed text-sim print:border-rule print:bg-transparent"
    >
      <span className="font-semibold uppercase tracking-[0.12em]">Fixture</span>
      <span className="mx-2 opacity-50">/</span>
      {children}
    </div>
  );
}

export function Field({ label, children, mono = false }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">{label}</dt>
      <dd className={`tnum mt-1 break-words text-[13px] text-ink ${mono ? "font-mono text-[11px]" : ""}`}>{children}</dd>
    </div>
  );
}

/** A control that cannot be used must always say why. */
export function DisabledControl({
  label,
  reason,
  id,
}: {
  label: string;
  reason: string;
  id: string;
}) {
  const describedBy = `${id}-why`;
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled
        aria-describedby={describedBy}
        title={reason}
        className="cursor-not-allowed rounded-md border border-rule bg-paper-sunken px-3 py-1.5 text-xs font-medium text-ink-faint"
      >
        {label}
      </button>
      <span id={describedBy} className="max-w-xs text-[11px] leading-relaxed text-ink-faint">
        {reason}
      </span>
    </span>
  );
}

export function ScrollX({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      {children}
    </div>
  );
}
