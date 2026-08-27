import type { EquityView } from "@/demo/brief";
import { ProvenanceTag } from "./ProvenanceTag";

/**
 * Equity is where the biggest lie in an offer letter usually lives, and it is
 * usually not a lie anyone told on purpose.
 *
 * When the employer is listed, the grant is valuable at a price anyone can look
 * up, and we can compute it. When the employer is private and quotes the grant at
 * the PREFERRED price, we cannot — and this panel says so rather than printing a
 * number that would be wrong in the employer's favour.
 */
export function EquityPanel({ equity }: { equity: EquityView }) {
  const unknown = equity.state === "equity_value_unknown";

  return (
    <section
      className={`overflow-hidden rounded-lg border ${unknown ? "border-medium/45" : "border-rule"} bg-paper-raised`}
    >
      <header className={`border-b px-6 py-4 ${unknown ? "border-medium/30 bg-medium/[0.06]" : "border-rule bg-paper-sunken"}`}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-soft">
            {equity.instrument} grant
          </h3>
          <ProvenanceTag provenance={equity.provenance} />
          <span
            className={`ml-auto rounded-sm border px-1.5 py-0.5 font-mono text-[10.5px] ${
              unknown ? "border-medium/40 bg-medium/10 text-medium" : "border-accent/35 bg-accent-soft text-accent-ink"
            }`}
          >
            {equity.state}
          </span>
        </div>
      </header>

      <div className="grid gap-px bg-rule sm:grid-cols-4">
        <Stat label="Units" value={equity.units === null ? "Not stated" : equity.units.toLocaleString("en-US")} />
        <Stat
          label={unknown ? "Quoted at (preferred)" : "Quoted at (market)"}
          value={equity.pricePerUnit === null ? "Not stated" : `$${equity.pricePerUnit.toFixed(2)}`}
        />
        <Stat
          label="Employer headline"
          value={equity.quotedValue ? equity.quotedValue.text : "Not stated"}
          muted={unknown}
          strike={unknown}
        />
        <Stat
          label="Value to you"
          value={unknown ? "Not computable" : (equity.annualized?.text ?? "—")}
          sub={unknown ? "see below" : "per year, over the vest"}
          warn={unknown}
        />
      </div>

      <div className="border-t border-rule p-6">
        <p className="max-w-3xl text-sm leading-relaxed text-ink-soft">{equity.note}</p>

        {unknown && equity.discountFloor && equity.discountCeiling ? (
          <div className="mt-5">
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-medium">
              Why the headline overstates it
            </h4>
            <p className="max-w-3xl text-sm leading-relaxed text-ink-soft">
              A 409A valuation prices <em>common</em> stock — the class you are being granted. The last preferred
              round prices a senior class carrying a liquidation preference and protective provisions you will
              not have. A 409A common valuation is typically a <span className="font-medium text-ink">10% to 30%+ discount</span>{" "}
              to the last preferred price. Applying that band to this grant:
            </p>

            <DiscountBand
              headline={equity.quotedValue?.text ?? "—"}
              low={equity.discountFloor.text}
              high={equity.discountCeiling.text}
            />

            <p className="mt-4 max-w-3xl text-sm leading-relaxed text-ink-soft">
              So the letter overstates the grant by somewhere between{" "}
              <span className="tnum font-medium text-ink">{equity.overstatementLow?.text}</span> and{" "}
              <span className="tnum font-medium text-ink">{equity.overstatementHigh?.text}</span> — and we do not
              know where in that band, because the employer has not disclosed the current 409A. Ask for it in
              writing. It is a number they already have.
            </p>
          </div>
        ) : null}

        <dl className="mt-6 grid gap-4 border-t border-rule pt-5 text-xs sm:grid-cols-3">
          <Term k="Vesting" v={`${equity.vestingMonths} months`} />
          <Term k="Cliff" v={`${equity.cliffMonths} months`} />
          <Term k="Acceleration" v={equity.acceleration} />
        </dl>
      </div>
    </section>
  );
}

function DiscountBand({ headline, low, high }: { headline: string; low: string; high: string }) {
  return (
    <div className="mt-4 overflow-x-auto">
      <div className="min-w-[420px]">
        <div className="relative h-11">
          <div className="absolute inset-x-0 top-4 h-3 rounded-sm bg-paper-sunken ring-1 ring-inset ring-rule" />
          <div className="absolute left-0 top-4 h-3 w-[70%] rounded-l-sm bg-medium/25" />
          <div className="absolute left-[70%] top-4 h-3 w-[20%] bg-medium/45" />
          <span className="absolute left-[70%] top-1.5 h-8 w-px bg-medium" />
          <span className="absolute left-[90%] top-1.5 h-8 w-px bg-medium" />
          <span className="absolute right-0 top-1.5 h-8 w-px bg-ink-faint" />
        </div>
        <div className="tnum flex justify-between text-[11px] text-ink-faint">
          <span>
            <span className="block font-medium text-medium">{low}</span>
            30% discount
          </span>
          <span className="text-center">
            <span className="block font-medium text-medium">{high}</span>
            10% discount
          </span>
          <span className="text-right">
            <span className="block font-medium text-ink-soft line-through">{headline}</span>
            employer headline
          </span>
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  muted = false,
  warn = false,
  strike = false,
}: {
  label: string;
  value: string;
  sub?: string;
  muted?: boolean;
  warn?: boolean;
  strike?: boolean;
}) {
  return (
    <div className="bg-paper-raised px-5 py-4">
      <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">{label}</div>
      <div
        className={`tnum mt-1.5 text-lg font-semibold ${warn ? "text-medium" : muted ? "text-ink-faint" : "text-ink"} ${
          strike ? "line-through decoration-1" : ""
        }`}
      >
        {value}
      </div>
      {sub ? <div className="mt-0.5 text-[11px] text-ink-faint">{sub}</div> : null}
    </div>
  );
}

function Term({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">{k}</dt>
      <dd className="mt-1 text-ink-soft">{v}</dd>
    </div>
  );
}
