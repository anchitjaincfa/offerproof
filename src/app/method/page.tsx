import type { Metadata } from "next";
import Link from "next/link";
import { LAMBDA } from "@/contracts/policy";
import { POLICY_VERSION } from "@/contracts/version";
import { DEMO_COMPUTATION } from "@/demo/brief";

export const metadata: Metadata = {
  title: "The method",
  description:
    "How Offerproof produces a number: three axes, the lambda policy, the unit rule, where the residual goes, and why there is no settlement forecast.",
};

const V = DEMO_COMPUTATION.byPolicy.balanced;
const N = DEMO_COMPUTATION.normalization;

export default function MethodPage() {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-rule">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-4 px-6 py-6">
          <Link
            href="/"
            className="flex items-baseline gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span className="font-display text-2xl tracking-tight">Offerproof</span>
            <span className="rounded-full border border-rule px-2 py-0.5 text-[10px] font-medium uppercase tracking-widest text-ink-faint">
              Method
            </span>
          </Link>
          <nav className="flex items-center gap-6 text-sm text-ink-soft">
            <Link href="/demo" className="hover:text-ink">Worked example</Link>
            <Link href="/start" className="hover:text-ink">Start a review</Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 pb-24">
        <section className="border-b border-rule py-14">
          <p className="mb-3 text-xs font-medium uppercase tracking-[0.18em] text-accent">
            Policy v{POLICY_VERSION}
          </p>
          <h1 className="font-display text-5xl leading-[1.05] tracking-tight">How the number is produced</h1>
          <p className="mt-6 text-lg leading-relaxed text-ink-soft">
            This page is the whole method. Not a summary of it, not a sales version of it — the actual rules,
            the actual formula, and a worked example with the arithmetic on the page. If you would rather run
            it yourself and never speak to us, everything you need is below.
          </p>
          <p className="mt-4 text-sm leading-relaxed text-ink-faint">
            We publish it because the alternative is asking you to trust a number from a service you have never
            used, about the most consequential financial conversation of your year. A method you cannot audit
            is a method you should not act on.
          </p>
        </section>

        {/* ---------------------------------------------------- */}
        <Section n="01" title="Three axes, never one number">
          <P>
            Total compensation is not a scalar. Adding a salary, a signing bonus and a four-year equity grant
            into one figure produces a number that cannot be negotiated, because no single person at the
            employer has authority over all three, and because the three behave nothing alike.
          </P>
          <div className="my-6 grid gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-3">
            <Axis
              k="A"
              title="Recurring cash"
              body="Base salary plus any fixed recurring payment, plus the target bonus credited at an attainment prior. Compounds: it anchors every future raise and every future offer."
            />
            <Axis
              k="B"
              title="One-time cash"
              body="Signing bonus, relocation, buyout of forfeited compensation. Arrives fast, does not repeat, and usually carries a clawback."
            />
            <Axis
              k="C"
              title="Equity"
              body="The grant and its terms. Largest headline, longest wait, and the axis where the quoted number is most often not the number."
            />
          </div>
          <P>
            The ask is computed and stated per axis. A brief that says {"“"}ask for $60,000 more{"”"} is useless;
            a brief that says which $30,240 goes on base and which $29,120 goes on the signing bonus is
            something you can put in an email.
          </P>
        </Section>

        {/* ---------------------------------------------------- */}
        <Section n="02" title="Normalising the offer">
          <P>
            Before anything is compared, the offer is put into one domain: recurring cash per year. A target
            bonus is not guaranteed money, so it is credited at a published attainment prior rather than at
            face value.
          </P>
          <Formula>recurring_cash = base + fixed_recurring + base × bonus_pct × attainment_prior</Formula>
          <P>
            The prior in the worked example is {N.attainmentPrior.toFixed(2)}. It is a stated assumption, not a
            hidden one, and the twelve questions include one that replaces it: ask the employer what the bonus
            actually paid for the last two cycles, and the assumption goes away.
          </P>
        </Section>

        {/* ---------------------------------------------------- */}
        <Section n="03" title="The λ policy">
          <P>
            You give us a target. The offer is below it. The question is how high to open so that a normal
            negotiation lands on your target rather than short of it.
          </P>
          <P>
            λ is the share of the opening gap you assume the employer closes. If you assume they meet you
            halfway, λ = 0.50 and you open at twice the gap. That is the whole idea.
          </P>
          <Formula>ask = offer + (target − offer) ÷ λ</Formula>
          <div className="my-6 grid gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-3">
            {(["assertive", "balanced", "conservative"] as const).map((p) => (
              <div key={p} className="bg-paper-raised p-5">
                <div className="text-sm font-semibold capitalize text-ink">{p}</div>
                <div className="tnum mt-0.5 font-mono text-[11px] text-ink-faint">λ = {LAMBDA[p].toFixed(2)}</div>
                <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                  Assumes the employer closes {(LAMBDA[p] * 100).toFixed(0)}% of the gap you open.
                </p>
              </div>
            ))}
          </div>
          <Callout tone="warn" title="What λ is not">
            λ is not a prediction. It is an assumption you choose, stated out loud, so that the opening number
            follows from it arithmetically instead of from someone{"’"}s instinct about how bold you should be.
          </Callout>
        </Section>

        {/* ---------------------------------------------------- */}
        <Section n="04" title="The unit rule">
          <P>
            This is the rule that catches the most expensive mistake, and it is invisible unless you are
            looking for it.
          </P>
          <P>
            A recruiter tells you the ceiling for this level is $232,000. That is a{" "}
            <strong className="font-semibold text-ink">base salary</strong> number. Your target of{" "}
            {V.targetRecurring.text} is a <strong className="font-semibold text-ink">recurring cash</strong>{" "}
            number. Comparing them directly says the ceiling is below your target and there is nothing to
            negotiate for — which is wrong, and wrong in the employer{"’"}s favour.
          </P>
          <P>
            A disclosed ceiling must be lifted into the recurring-cash domain before it is allowed to constrain
            anything:
          </P>
          <Formula>{"lifted_ceiling = ceiling × (1 + bonus_pct × attainment_prior)"}</Formula>
          <div className="my-6 overflow-x-auto rounded-lg border border-rule">
            <table className="w-full min-w-[460px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-rule bg-paper-sunken text-[10px] uppercase tracking-[0.14em] text-ink-faint">
                  <th scope="col" className="px-4 py-2.5 font-medium">Figure</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Domain</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Value</th>
                </tr>
              </thead>
              <tbody className="text-ink-soft">
                <tr className="border-b border-rule">
                  <th scope="row" className="px-4 py-3 font-normal">Disclosed ceiling, as quoted</th>
                  <td className="px-4 py-3">base salary</td>
                  <td className="tnum px-4 py-3 text-right">$232,000</td>
                </tr>
                <tr className="border-b border-rule">
                  <th scope="row" className="px-4 py-3 font-normal">Same ceiling, lifted ×{N.multiplier.toFixed(2)}</th>
                  <td className="px-4 py-3">recurring cash</td>
                  <td className="tnum px-4 py-3 text-right font-semibold text-ink">
                    {V.liftedCeiling?.text ?? "—"}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="px-4 py-3 font-normal">Your target</th>
                  <td className="px-4 py-3">recurring cash</td>
                  <td className="tnum px-4 py-3 text-right">{V.targetRecurring.text}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <P>
            Lifted properly, the ceiling sits <em>above</em> the target rather than below it. The whole
            negotiation exists in that gap, and comparing raw numbers would have thrown it away.
          </P>
        </Section>

        {/* ---------------------------------------------------- */}
        <Section n="05" title="Where the residual goes">
          <P>
            When the lifted ceiling is below the opening anchor, the recurring ask is capped there. Asking
            above a ceiling the recruiter has stated spends credibility and buys nothing.
          </P>
          <P>
            What the cap refuses to carry is the residual, and it routes to one-time cash — but only if you
            authorised that substitution, and only across a horizon you chose. One-time cash does not compound.
            A one-year gap of $14,560 bridged over two years is $29,120 of signing bonus, and after those two
            years the shortfall is simply real. We say so rather than letting the totals look level.
          </P>
          <Formula>
            {"residual = anchor − min(anchor, lifted_ceiling)\none_time_ask = current_one_time + residual × bridge_years"}
          </Formula>
        </Section>

        {/* ---------------------------------------------------- */}
        <Section n="06" title="A worked example, with the arithmetic">
          <P>
            These are the exact numbers behind the{" "}
            <Link href="/demo" className="text-accent underline decoration-accent/30 underline-offset-2 hover:decoration-accent">
              worked example
            </Link>
            , computed by the same code that renders it. A simulated Staff Engineer offer, balanced posture.
          </P>

          <ol className="my-6 space-y-px overflow-hidden rounded-lg border border-rule bg-rule">
            <Step
              n={1}
              label="Normalise the offer"
              math={`${N.baseSalary.text} + ${N.baseSalary.text} × ${N.bonusPct.toFixed(2)} × ${N.attainmentPrior.toFixed(2)}`}
              result={N.recurringCash.text}
              note="Base plus the target bonus credited at the prior. Not base alone, and not base plus a bonus at face value."
            />
            <Step
              n={2}
              label="Measure the gap to your target"
              math={`${V.targetRecurring.text} − ${N.recurringCash.text}`}
              result={V.targetGap.text}
              note="Your target. Not a market number, not our opinion of what you are worth."
            />
            <Step
              n={3}
              label="Divide by λ to get the opening improvement"
              math={`${V.targetGap.text} ÷ ${V.lambda.toFixed(2)}`}
              result={V.openingImprovement.exact}
              note="If they close half of what you open, half of this lands — and half of this is exactly the gap."
            />
            <Step
              n={4}
              label="The opening anchor"
              math={`${N.recurringCash.text} + ${V.openingImprovement.exact}`}
              result={V.openingAnchorRecurring.exact}
              note="Before any ceiling is applied."
            />
            <Step
              n={5}
              label="Lift the disclosed ceiling into the same domain"
              math={`$232,000 × ${N.multiplier.toFixed(2)}`}
              result={V.liftedCeiling?.text ?? "—"}
              note="The unit rule. Below the anchor, so it binds."
            />
            <Step
              n={6}
              label="Cap the recurring ask"
              math={`min(${V.openingAnchorRecurring.exact}, ${V.liftedCeiling?.text ?? "—"})`}
              result={V.expectedRecurringCash.text}
              note="This is expected recurring cash. It is not a salary and must never be quoted as one."
            />
            <Step
              n={7}
              label="Convert back to a base-salary ask"
              math={`${V.expectedRecurringCash.text} ÷ ${N.multiplier.toFixed(2)}`}
              result={V.requestedBaseSalary.text}
              note="This is the number you say out loud. Different unit, different figure, same money."
            />
            <Step
              n={8}
              label="Route the residual to one-time cash"
              math={`(${V.openingAnchorRecurring.exact} − ${V.expectedRecurringCash.text}) × 2 years, on top of the $15,000 offered`}
              result={V.requests.find((r) => r.axis === "B_one_time_cash")?.absoluteAsk.text ?? "—"}
              note="Only because the candidate authorised substitution across a two-year bridge."
            />
          </ol>

          <AnchorDiagram
            offer={N.recurringCash.usd}
            target={V.targetRecurring.usd}
            anchor={V.openingAnchorRecurring.usd}
            offerLabel={N.recurringCash.text}
            targetLabel={V.targetRecurring.text}
            anchorLabel={V.openingAnchorRecurring.text}
            lambda={V.lambda}
          />

          <Callout tone="ok" title="Read the diagram this way">
            You open at {V.openingAnchorRecurring.text}. If the employer closes {(V.lambda * 100).toFixed(0)}% of
            the distance they see between your opening and their offer, you land on{" "}
            {V.targetRecurring.text} — your target. That is a statement about the policy, not about the
            employer.
          </Callout>
        </Section>

        {/* ---------------------------------------------------- */}
        <Section n="07" title="Why there is no settlement forecast">
          <P>
            The obvious thing to put at the top of a brief like this is a forecast: {"“"}expect to settle around
            $248,000.{"”"} It would look authoritative, it would be the most screenshotted element on the page,
            and we are not going to ship it.
          </P>
          <P>
            A forecast is a claim about how a specific employer behaves in a specific negotiation. Making one
            requires outcome data from completed negotiations. We have none. Anything we printed would be the
            λ arithmetic with a confidence interval bolted on to make it look empirical, and the reader would
            have no way to tell.
          </P>
          <P>
            So the brief shows the policy instead: here is the assumption, here is what follows from it, here
            is what has to happen for it to land. When we have enough tracked outcomes to say something real
            about settlement, we will publish the sample size alongside it. Until then the space stays empty on
            purpose — and it is marked on the brief as a roadmap item rather than quietly omitted.
          </P>
        </Section>

        {/* ---------------------------------------------------- */}
        <Section n="08" title="What the method will not do">
          <ul className="space-y-3 text-[15px] leading-relaxed text-ink-soft">
            <Rule>
              Invent your walk-away number. The minimum in your brief is the one you typed. Nothing in the
              method reads it, adjusts it, or suggests one.
            </Rule>
            <Rule>
              State a fact about your employer without a quoted passage, a named source and a date. A finding
              that cannot point at one is dropped before the page renders, and the brief tells you how many
              were dropped.
            </Rule>
            <Rule>
              Merge evidence quality into ask aggressiveness. They are two meters, drawn differently, and a
              hard ask on thin evidence is supposed to look alarming.
            </Rule>
            <Rule>
              Print a value for equity we cannot compute. If the grant is quoted at a preferred price, the brief
              reports <code className="font-mono text-[13px] text-medium">equity_value_unknown</code> and shows
              the discount band instead of a number that would flatter the offer.
            </Rule>
          </ul>
        </Section>

        <footer className="border-t border-rule pt-10">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/demo"
              className="rounded-md bg-ink px-5 py-3 text-sm font-medium text-paper transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              See the method applied
            </Link>
            <Link
              href="/start"
              className="rounded-md border border-rule px-5 py-3 text-sm font-medium text-ink transition-colors hover:bg-paper-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Start a review
            </Link>
          </div>
          <p className="mt-8 text-xs leading-relaxed text-ink-faint">
            Policy v{POLICY_VERSION}. Changes to λ, to the attainment prior, or to the verdict rules are
            versioned, and every brief records the version that produced it so an old brief is never silently
            reinterpreted by a newer rule.
          </p>
        </footer>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Section({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-rule py-12">
      <p className="tnum mb-2 text-xs font-medium tracking-[0.18em] text-accent">{n}</p>
      <h2 className="mb-5 font-display text-3xl leading-tight tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

function P({ children }: { children: React.ReactNode }) {
  return <p className="mb-4 text-[15px] leading-relaxed text-ink-soft last:mb-0">{children}</p>;
}

function Formula({ children }: { children: React.ReactNode }) {
  return (
    <pre className="my-5 overflow-x-auto rounded-md border border-rule bg-paper-sunken px-5 py-4 font-mono text-[13px] leading-relaxed text-ink">
      {children}
    </pre>
  );
}

function Axis({ k, title, body }: { k: string; title: string; body: string }) {
  return (
    <div className="bg-paper-raised p-5">
      <div className="font-display text-3xl leading-none text-accent">{k}</div>
      <h3 className="mt-2 text-sm font-semibold text-ink">{title}</h3>
      <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">{body}</p>
    </div>
  );
}

function Step({
  n,
  label,
  math,
  result,
  note,
}: {
  n: number;
  label: string;
  math: string;
  result: string;
  note: string;
}) {
  return (
    <li className="bg-paper-raised px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-sm font-semibold text-ink">
          <span className="tnum mr-2 text-ink-faint">{n}</span>
          {label}
        </h3>
        <span className="tnum font-display text-2xl leading-none tracking-tight text-ink">{result}</span>
      </div>
      <p className="tnum mt-1.5 overflow-x-auto font-mono text-[12px] text-ink-soft">{math}</p>
      <p className="mt-1.5 text-xs leading-relaxed text-ink-faint">{note}</p>
    </li>
  );
}

function Callout({ tone, title, children }: { tone: "warn" | "ok"; title: string; children: React.ReactNode }) {
  const frame =
    tone === "warn" ? "border-medium/40 bg-medium/[0.06]" : "border-accent/35 bg-accent-soft";
  const head = tone === "warn" ? "text-medium" : "text-accent-ink";
  return (
    <div className={`my-6 rounded-md border p-5 ${frame}`}>
      <h3 className={`mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] ${head}`}>{title}</h3>
      <p className="text-sm leading-relaxed text-ink-soft">{children}</p>
    </div>
  );
}

function Rule({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden="true" className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-critical" />
      <span>{children}</span>
    </li>
  );
}

/**
 * The mechanic drawn once, because a number line says it faster than a paragraph:
 * you open past the target, and the employer's concession walks you back onto it.
 */
function AnchorDiagram({
  offer,
  target,
  anchor,
  offerLabel,
  targetLabel,
  anchorLabel,
  lambda,
}: {
  offer: number;
  target: number;
  anchor: number;
  offerLabel: string;
  targetLabel: string;
  anchorLabel: string;
  lambda: number;
}) {
  const pad = (anchor - offer) * 0.16;
  const lo = offer - pad;
  const hi = anchor + pad;
  const x = (v: number) => 40 + ((v - lo) / (hi - lo)) * 620;
  const y = 96;

  return (
    <figure className="my-8 overflow-x-auto rounded-lg border border-rule bg-paper-raised p-5">
      <svg viewBox="0 0 700 150" className="h-auto w-full min-w-[560px]" role="img" aria-label={`Number line from ${offerLabel} offered, through your target of ${targetLabel}, to an opening anchor of ${anchorLabel}.`}>
        {/* the gap you open */}
        <line x1={x(offer)} y1={y} x2={x(anchor)} y2={y} className="stroke-rule" strokeWidth="10" strokeLinecap="round" />
        {/* the share they close */}
        <line
          x1={x(anchor)}
          y1={y}
          x2={x(anchor - (anchor - offer) * lambda)}
          y2={y}
          className="stroke-accent"
          strokeWidth="10"
          strokeLinecap="round"
        />
        {[
          { v: offer, label: "Offered", val: offerLabel, cls: "fill-ink-faint", anchorPos: "start" as const },
          { v: target, label: "Your target", val: targetLabel, cls: "fill-accent", anchorPos: "middle" as const },
          { v: anchor, label: "You open at", val: anchorLabel, cls: "fill-ink", anchorPos: "end" as const },
        ].map((m) => (
          <g key={m.label}>
            <line x1={x(m.v)} y1={y - 16} x2={x(m.v)} y2={y + 16} className="stroke-ink" strokeWidth="1.5" />
            <text x={x(m.v)} y={y - 32} textAnchor={m.anchorPos} className="fill-ink-faint text-[11px]">
              {m.label}
            </text>
            <text x={x(m.v)} y={y - 46} textAnchor={m.anchorPos} className={`${m.cls} text-[15px] font-semibold`}>
              {m.val}
            </text>
          </g>
        ))}
        <text x={(x(anchor) + x(anchor - (anchor - offer) * lambda)) / 2} y={y + 32} textAnchor="middle" className="fill-accent text-[11px]">
          they close {(lambda * 100).toFixed(0)}% …
        </text>
        <text x={x(target)} y={y + 48} textAnchor="middle" className="fill-ink-soft text-[11px]">
          … and you land here
        </text>
      </svg>
      <figcaption className="mt-3 text-xs leading-relaxed text-ink-faint">
        The accent segment is the concession the policy assumes. It is an assumption you chose, not a forecast
        of what this employer will do.
      </figcaption>
    </figure>
  );
}
