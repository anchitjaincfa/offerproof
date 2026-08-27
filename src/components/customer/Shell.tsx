import Link from "next/link";

export function Shell({
  children,
  step,
}: {
  children: React.ReactNode;
  step?: { readonly n: number; readonly of: number; readonly label: string };
}) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-rule">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-6">
          <Link href="/" className="flex items-baseline gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <span className="font-display text-2xl tracking-tight">Offerproof</span>
            <span className="rounded-full border border-rule px-2 py-0.5 text-[10px] font-medium uppercase tracking-widest text-ink-faint">
              Pilot
            </span>
          </Link>
          <nav className="flex items-center gap-6 text-sm text-ink-soft">
            <Link href="/demo" className="hover:text-ink">Worked example</Link>
            <Link href="/method" className="hover:text-ink">Method</Link>
          </nav>
        </div>
        {step ? (
          <div className="mx-auto max-w-5xl px-6 pb-4">
            <div className="flex items-center gap-3">
              <span className="tnum text-[10px] font-medium uppercase tracking-[0.16em] text-accent">
                Step {step.n} of {step.of}
              </span>
              <span className="text-[10px] uppercase tracking-[0.16em] text-ink-faint">{step.label}</span>
              <div className="ml-auto flex w-32 gap-1" aria-hidden="true">
                {Array.from({ length: step.of }, (_, i) => (
                  <span
                    key={i}
                    className={`h-1 flex-1 rounded-full ${i < step.n ? "bg-accent" : "bg-rule"}`}
                  />
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </header>
      {children}
      <footer className="mx-auto max-w-5xl px-6 pb-16 pt-10 text-xs leading-relaxed text-ink-faint">
        <p>
          Offerproof provides compensation research and negotiation coaching. It is not legal, tax, or
          financial advice, and it is not a law firm.
        </p>
      </footer>
    </div>
  );
}
