import type { Money } from "@/contracts/money";
import { scale } from "@/domain/money/money";
import { TAX_ESTIMATE_DISCLAIMER, type Supported } from "./types";

export interface StateRate {
  readonly code: string;
  readonly name: string;
  /** A FLAT effective rate on high-earner wage income. Deliberately crude. */
  readonly effectiveRate: number;
  readonly note: string;
}

/**
 * A flat effective-rate table for the largest states by population.
 *
 * A flat rate is wrong in the way a ruler is wrong: it is the same amount wrong
 * every time, which makes it useful for COMPARING two offers and useless for
 * filing a return. Progressive states are approximated at a rate typical of a
 * $200k-$400k wage earner. Anything not in this table returns `unsupported`
 * rather than a fabricated national average.
 */
export const STATE_EFFECTIVE_RATES_2026: Readonly<Record<string, StateRate>> = {
  CA: { code: "CA", name: "California", effectiveRate: 0.075, note: "Progressive to 12.3% plus a 1% mental-health surcharge above $1M; approximated at a $200k-$400k wage level." },
  TX: { code: "TX", name: "Texas", effectiveRate: 0, note: "No state income tax on wages." },
  FL: { code: "FL", name: "Florida", effectiveRate: 0, note: "No state income tax on wages." },
  NY: { code: "NY", name: "New York", effectiveRate: 0.062, note: "State only. New York City residents owe roughly 3-4% more in local income tax, which this rate excludes." },
  PA: { code: "PA", name: "Pennsylvania", effectiveRate: 0.0307, note: "Flat state rate. Most municipalities add roughly 1-4% in local earned income tax." },
  IL: { code: "IL", name: "Illinois", effectiveRate: 0.0495, note: "Flat state rate." },
  OH: { code: "OH", name: "Ohio", effectiveRate: 0.03, note: "Approximated. Many municipalities add roughly 1-2.5%." },
  GA: { code: "GA", name: "Georgia", effectiveRate: 0.0499, note: "Flat state rate, still stepping down under enacted schedule." },
  NC: { code: "NC", name: "North Carolina", effectiveRate: 0.0399, note: "Flat state rate, still stepping down under enacted schedule." },
  MI: { code: "MI", name: "Michigan", effectiveRate: 0.0425, note: "Flat state rate. Some cities add roughly 1-2.4%." },
  NJ: { code: "NJ", name: "New Jersey", effectiveRate: 0.055, note: "Progressive to 10.75%; approximated at a $200k-$400k wage level." },
  VA: { code: "VA", name: "Virginia", effectiveRate: 0.055, note: "Top rate of 5.75% reached at $17k of taxable income, so the effective rate is close to flat for high earners." },
  WA: { code: "WA", name: "Washington", effectiveRate: 0, note: "No income tax on wages. A 7% tax applies to long-term capital gains above an annual exclusion, which can matter for equity." },
  MA: { code: "MA", name: "Massachusetts", effectiveRate: 0.05, note: "Flat 5%, plus a 4% surtax on income above roughly $1M which this rate excludes." },
};

export interface StateEstimate {
  readonly rate: StateRate;
  readonly tax: Money;
  readonly disclaimer: string;
}

/**
 * Look up a state. An unsupported state returns a REASON, never a guess — a
 * comparison between two offers is worse than useless if one side is invented.
 */
export function stateIncomeTax(args: { grossWages: Money; stateCode: string }): Supported<StateEstimate> {
  const code = args.stateCode.trim().toUpperCase();
  const rate = STATE_EFFECTIVE_RATES_2026[code];
  if (!rate) {
    return {
      supported: false,
      reason:
        `No effective-rate estimate is available for "${code}". Supported states are ` +
        `${supportedStateCodes().join(", ")}. Rather than substitute an average, this returns nothing.`,
    };
  }
  return {
    supported: true,
    rate,
    tax: scale(args.grossWages, rate.effectiveRate),
    disclaimer: TAX_ESTIMATE_DISCLAIMER,
  };
}

export function supportedStateCodes(): readonly string[] {
  return Object.keys(STATE_EFFECTIVE_RATES_2026).sort();
}

export function isStateSupported(stateCode: string): boolean {
  return stateCode.trim().toUpperCase() in STATE_EFFECTIVE_RATES_2026;
}
