import Link from "next/link";

const PILLARS = [
  {
    k: "01",
    h: "An exact number, with the reasoning shown",
    p: "Not “ask for more.” A specific opening ask on each axis — base, one-time cash, equity — derived from a published policy you can audit, with the arithmetic on the page.",
  },
  {
    k: "02",
    h: "The employer, not just the offer",
    p: "Layoffs, WARN filings, restructuring charges, going-concern language, leadership churn — read out of SEC EDGAR and state public records, quoted and dated.",
  },
  {
    k: "03",
    h: "The questions they hope you won’t ask",
    p: "Twelve questions tuned to this employer and this offer, plus rebuttals to the eight deflections every recruiter uses.",
  },
];

const STEPS = [
  ["Send the offer", "Upload the letter or paste the terms. Every parsed field is yours to correct before anything is computed."],
  ["Tell us your line", "Your target, your true minimum, what you'd trade. The walk-away number is yours — we never invent one."],
  ["We do the work", "Agents read the offer and the public record. Every claim carries a citation, or it does not ship."],
  ["You get the brief", "Verdict, the ask, the ladder, the red flags, the scripts. A human reviews and approves it before you see it."],
];

export default function Home() {
  return (
    <main className="mx-auto max-w-5xl px-6 pb-24">
      <header className="flex items-center justify-between py-8">
        <div className="flex items-baseline gap-2">
          <span className="font-display text-2xl tracking-tight">Offerproof</span>
          <span className="rounded-full border border-rule px-2 py-0.5 text-[10px] font-medium uppercase tracking-widest text-ink-faint">
            Pilot
          </span>
        </div>
        <nav className="flex items-center gap-6 text-sm text-ink-soft">
          <Link href="/demo" className="hover:text-ink">Worked example</Link>
          <Link href="/method" className="hover:text-ink">Method</Link>
        </nav>
      </header>

      {/* data-smoke-sentinel: the preview lane asserts a COMPUTED style here.
          A Tailwind v3 config in a v4 project builds green and renders unstyled;
          only a computed-style assertion catches that. */}
      <section data-smoke-sentinel className="block py-16">
        <p className="mb-5 text-xs font-medium uppercase tracking-[0.18em] text-accent">
          48-hour offer review &amp; negotiation
        </p>
        <h1 className="font-display text-5xl leading-[1.05] tracking-tight sm:text-6xl">
          Pressure-test the offer
          <br />
          before you sign.
        </h1>
        <p className="mt-6 max-w-2xl text-lg leading-relaxed text-ink-soft">
          You get one shot at the number, and you’re negotiating against someone who
          does this every day and knows what the band actually is. Offerproof reads
          your offer, researches the employer against public records, and hands you an
          exact counteroffer you can defend — in 48 hours.
        </p>

        <div className="mt-9 flex flex-wrap items-center gap-3">
          <Link
            href="/demo"
            className="rounded-md bg-ink px-5 py-3 text-sm font-medium text-paper transition-opacity hover:opacity-90"
          >
            See a worked example
          </Link>
          <Link
            href="/start"
            className="rounded-md border border-rule px-5 py-3 text-sm font-medium text-ink transition-colors hover:bg-paper-sunken"
          >
            Start a review
          </Link>
          <span className="text-sm text-ink-faint">$299 flat · no success fee</span>
        </div>
      </section>

      <section className="grid gap-10 border-t border-rule py-14 sm:grid-cols-3">
        {PILLARS.map((c) => (
          <div key={c.k}>
            <div className="tnum mb-3 text-xs font-medium tracking-widest text-accent">{c.k}</div>
            <h2 className="mb-2 text-base font-semibold leading-snug">{c.h}</h2>
            <p className="text-sm leading-relaxed text-ink-soft">{c.p}</p>
          </div>
        ))}
      </section>

      <section className="border-t border-rule py-14">
        <h2 className="font-display text-3xl tracking-tight">How it works</h2>
        <ol className="mt-8 grid gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-2">
          {STEPS.map(([h, p], i) => (
            <li key={h} className="bg-paper-raised p-6">
              <div className="tnum mb-2 text-xs font-medium text-ink-faint">Step {i + 1}</div>
              <h3 className="mb-1.5 text-sm font-semibold">{h}</h3>
              <p className="text-sm leading-relaxed text-ink-soft">{p}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-t border-rule py-14">
        <h2 className="font-display text-3xl tracking-tight">Why this doesn’t exist yet</h2>
        <div className="mt-6 grid gap-8 sm:grid-cols-2">
          <p className="text-sm leading-relaxed text-ink-soft">
            The market is barbelled. On one end, AI script generators that will happily
            write you a confident email built on nothing. On the other, excellent human
            negotiation practices charging $2,250 to $11,000 — and most of them won’t
            take you under $130K, or under $400K.
          </p>
          <p className="text-sm leading-relaxed text-ink-soft">
            Nobody sits in the middle, and nobody combines all three things that matter:
            what the role actually pays, what shape the employer is actually in, and
            someone who will help you execute. The employer half runs on free public
            records. That’s the gap.
          </p>
        </div>
      </section>

      <section className="mb-8 rounded-lg border border-accent/30 bg-accent-soft p-7">
        <h2 className="mb-3 text-sm font-semibold text-accent-ink">How this works right now</h2>
        <p className="mb-3 text-sm leading-relaxed text-ink-soft">
          Offerproof is a <strong className="font-semibold text-ink">rules-based negotiation
          calculator</strong>. It computes a scenario from the figures you give it and the sources
          it cites, under assumptions it shows you. In its current deterministic mode,{" "}
          <strong className="font-semibold text-ink">no AI model reviews or narrates your offer</strong> —
          the arithmetic is plain, tested code, and the employer evidence is quoted from public records.
        </p>
        <p className="text-sm leading-relaxed text-ink-soft">
          Two limits worth stating plainly. Public filings can establish what happened at a
          company; they rarely establish what that company will pay for your role, level and
          location — so where we lack compensation evidence for an axis, we say so rather than
          implying a market-backed number. And the ask is a <em>policy</em>, not a prediction: we
          do not forecast what you will settle at, because we have no outcome data yet to support
          such a claim.
        </p>
      </section>

      <section className="rounded-lg border border-rule bg-paper-sunken p-7">
        <h2 className="mb-3 text-sm font-semibold">What we will not do</h2>
        <ul className="space-y-2 text-sm leading-relaxed text-ink-soft">
          <li>— Show you a number without showing you where it came from.</li>
          <li>— State a claim about your employer without a dated, quoted source.</li>
          <li>— Tell you a clause is unenforceable. We are not your lawyer, and that is a question for one.</li>
          <li>— Invent your walk-away line. That number is yours; we only hold you to it.</li>
        </ul>
      </section>

      <footer className="mt-14 border-t border-rule pt-8 text-xs leading-relaxed text-ink-faint">
        <p className="mb-2">
          Offerproof is a pilot. It provides compensation research and negotiation
          coaching. It is not legal, tax, or financial advice, it is not a law firm, and it does
          not independently determine what your offer is worth — it calculates a scenario from
          the inputs and disclosed assumptions shown on each page.
        </p>
        <p>© 2026 Offerproof</p>
      </footer>
    </main>
  );
}
