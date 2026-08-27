import type { AxisRequestView, NormalizationView, PolicyView } from "@/demo/compute";

/**
 * The ask, across the three axes.
 *
 * Delta and absolute ask are shown SIDE BY SIDE, always, because conflating them
 * is the classic failure: a brief that says "ask for $30,240" when the number to
 * put in the email is $232,000 has cost the reader the negotiation.
 *
 * Requested base salary and expected recurring cash are also shown separately.
 * They are different units — one is a salary, the other is a salary plus a
 * discounted bonus — and quoting the second one to a recruiter as if it were the
 * first is how people get told their expectations are unrealistic.
 */
export function AskBreakdown({ view, normalization }: { view: PolicyView; normalization: NormalizationView }) {
  return (
    <section aria-labelledby="op-ask" className="scroll-mt-8">
      <SectionHead
        id="op-ask"
        eyebrow="The ask"
        title="What to actually put in the email"
        lede="Every row shows the increase and the number you quote. They are never the same number, and only one of them belongs in the message."
      />

      <div className="mb-6 grid gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-2">
        <HeadlineCell
          label="Requested base salary"
          unit="base only, per year"
          value={view.requestedBaseSalary.text}
          caption="This is the figure you say out loud."
          emphasis
        />
        <HeadlineCell
          label="Expected recurring cash"
          unit={`base + bonus at ${(normalization.bonusPct * 100).toFixed(0)}% × ${normalization.attainmentPrior.toFixed(2)} prior`}
          value={view.expectedRecurringCash.text}
          caption="What that base is worth once the bonus is credited. Never quote this as a salary."
        />
      </div>

      <div className="overflow-x-auto rounded-lg border border-rule">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <caption className="sr-only">
            Requested change by axis, showing the increase over the current offer and the absolute figure to ask for.
          </caption>
          <thead>
            <tr className="border-b border-rule bg-paper-sunken text-[10px] uppercase tracking-[0.14em] text-ink-faint">
              <th scope="col" className="px-4 py-2.5 font-medium">Axis / component</th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">On the table now</th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">Delta</th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">Absolute ask</th>
            </tr>
          </thead>
          <tbody>
            {view.requests.map((r) => (
              <Row key={r.calculationId} r={r} />
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-xs leading-relaxed text-ink-faint">
        Axis A rows describe the same money two ways — the base you request, and what that base is worth
        with the bonus credited. They are not additive. Axes B and C are separate money.
      </p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <DerivationCard view={view} />
        <ConstraintsCard view={view} />
      </div>
    </section>
  );
}

function Row({ r }: { r: AxisRequestView }) {
  return (
    <tr className="border-b border-rule last:border-0 align-top">
      <th scope="row" className="px-4 py-4 font-normal">
        <div className="text-[10px] uppercase tracking-[0.12em] text-ink-faint">{r.axisLabel}</div>
        <div className="mt-0.5 text-sm font-semibold text-ink">{r.label}</div>
        <div className="mt-0.5 text-xs text-ink-faint">{r.unit}</div>
        {r.flag ? (
          <div className="mt-1.5 inline-block rounded-sm border border-medium/40 bg-medium/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] text-medium">
            {r.flag}
          </div>
        ) : null}
        <p className="mt-2 max-w-md text-xs leading-relaxed text-ink-soft">{r.rationale}</p>
      </th>
      <td className="tnum px-4 py-4 text-right text-sm text-ink-soft">{r.current.text}</td>
      <td className="tnum px-4 py-4 text-right text-sm font-medium text-accent">
        {r.delta.usd > 0 ? "+" : ""}
        {r.delta.text}
      </td>
      <td className="tnum px-4 py-4 text-right text-base font-semibold text-ink">{r.absoluteAsk.text}</td>
    </tr>
  );
}

function HeadlineCell({
  label,
  unit,
  value,
  caption,
  emphasis = false,
}: {
  label: string;
  unit: string;
  value: string;
  caption: string;
  emphasis?: boolean;
}) {
  return (
    <div className="bg-paper-raised p-6">
      <div className="text-[10px] font-medium uppercase tracking-[0.16em] text-ink-faint">{label}</div>
      <div className={`tnum mt-2 font-display tracking-tight ${emphasis ? "text-5xl text-ink" : "text-4xl text-ink-soft"}`}>
        {value}
      </div>
      <div className="mt-1 text-xs text-ink-faint">{unit}</div>
      <p className="mt-3 text-xs leading-relaxed text-ink-soft">{caption}</p>
    </div>
  );
}

function DerivationCard({ view }: { view: PolicyView }) {
  return (
    <div className="rounded-md border border-rule bg-paper-sunken p-5">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-ink-soft">How this number was reached</h3>
      <dl className="space-y-1.5 font-mono text-[12px] leading-relaxed">
        <Line k="target" v={view.targetRecurring.text} note="yours" />
        <Line k="gap to target" v={view.targetGap.text} />
        <Line k={`÷ λ = ${view.lambda.toFixed(2)}`} v={view.openingImprovement.exact} note="opening improvement" />
        <Line k="opening anchor" v={view.openingAnchorRecurring.exact} />
        {view.liftedCeiling ? <Line k="lifted ceiling" v={view.liftedCeiling.text} note="binds" /> : null}
        <Line k="recurring ask" v={view.expectedRecurringCash.text} strong />
        {view.residualRecurring.usd > 0 ? (
          <Line k="residual → one-time" v={view.residualRecurring.exact} note="per year" />
        ) : null}
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-ink-soft">
        Read it as: if they close about {(view.lambda * 100).toFixed(0)}% of the gap you opened, you land on your
        target of {view.targetRecurring.text}. That is the policy. It is not a prediction of what they will do.
      </p>
    </div>
  );
}

function Line({ k, v, note, strong = false }: { k: string; v: string; note?: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-rule/60 pb-1.5 last:border-0">
      <dt className="text-ink-faint">
        {k}
        {note ? <span className="ml-1.5 not-italic opacity-70">({note})</span> : null}
      </dt>
      <dd className={`tnum shrink-0 ${strong ? "font-semibold text-ink" : "text-ink-soft"}`}>{v}</dd>
    </div>
  );
}

function ConstraintsCard({ view }: { view: PolicyView }) {
  return (
    <div className="rounded-md border border-rule bg-paper-raised p-5">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-ink-soft">Constraints applied</h3>
      <ul className="space-y-2 text-xs leading-relaxed text-ink-soft">
        {view.constraintsApplied.map((c) => (
          <li key={c} className="flex gap-2">
            <span aria-hidden="true" className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" />
            <span className="font-mono text-[11.5px]">{c}</span>
          </li>
        ))}
      </ul>
      {view.uncertainties.length > 0 ? (
        <>
          <h3 className="mt-5 mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-medium">Things you should know</h3>
          <ul className="space-y-2 text-xs leading-relaxed text-ink-soft">
            {view.uncertainties.map((u) => (
              <li key={u} className="flex gap-2">
                <span aria-hidden="true" className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-medium" />
                <span>{u}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <div className="mt-5 rounded-sm border border-rule bg-paper-sunken p-3">
        <p className="text-xs leading-relaxed text-ink-faint">
          <span className="font-semibold text-ink-soft">No settlement forecast.</span> We have no outcome data,
          so a number claiming to predict where this lands would be a claim about employer behaviour we cannot
          support. We show the policy instead.
        </p>
      </div>
    </div>
  );
}

export function SectionHead({
  id,
  eyebrow,
  title,
  lede,
}: {
  id?: string;
  eyebrow: string;
  title: string;
  lede?: string;
}) {
  return (
    <header className="mb-6">
      <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.18em] text-accent">{eyebrow}</p>
      <h2 id={id} className="font-display text-3xl leading-tight tracking-tight">
        {title}
      </h2>
      {lede ? <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-ink-soft">{lede}</p> : null}
    </header>
  );
}
