import type { Money } from "@/contracts/money";
import { scale } from "@/domain/money/money";
import { type Supported } from "./types";

/**
 * Composite cost-of-living index, US average = 100.
 *
 * Indices like these are blunt: they weight housing heavily and say nothing about
 * whether a particular person's costs move with the average. They are here to
 * stop a relocation comparison being made in raw dollars, not to be precise.
 */
export const COST_OF_LIVING_INDEX: Readonly<Record<string, number>> = {
  "US average": 100,
  "San Jose, CA": 178,
  "San Francisco, CA": 169,
  "New York, NY": 154,
  "Los Angeles, CA": 145,
  "Boston, MA": 143,
  "San Diego, CA": 142,
  "Seattle, WA": 141,
  "Washington, DC": 138,
  "Portland, OR": 115,
  "Miami, FL": 113,
  "Denver, CO": 112,
  "Chicago, IL": 107,
  "Minneapolis, MN": 104,
  "Austin, TX": 103,
  "Phoenix, AZ": 103,
  "Philadelphia, PA": 103,
  "Dallas, TX": 101,
  "Atlanta, GA": 100,
  "Raleigh, NC": 98,
  "Houston, TX": 96,
  "Detroit, MI": 94,
  "Pittsburgh, PA": 92,
};

export interface ColComparison {
  readonly fromMetro: string;
  readonly toMetro: string;
  readonly fromIndex: number;
  readonly toIndex: number;
  /** What the amount must become in `toMetro` to hold purchasing power constant. */
  readonly equivalentAmount: Money;
  readonly ratio: number;
  readonly caveat: string;
}

const COL_CAVEAT =
  "A cost-of-living index is a blunt instrument, weighted heavily toward housing. It is a starting point for a " +
  "relocation conversation, not a settlement of one.";

export function costOfLivingIndex(metro: string): number | null {
  return COST_OF_LIVING_INDEX[metro] ?? null;
}

export function supportedMetros(): readonly string[] {
  return Object.keys(COST_OF_LIVING_INDEX).sort();
}

/** Translate an amount between metros so that purchasing power is held constant. */
export function equivalentPay(args: {
  amount: Money;
  fromMetro: string;
  toMetro: string;
}): Supported<ColComparison> {
  const fromIndex = costOfLivingIndex(args.fromMetro);
  const toIndex = costOfLivingIndex(args.toMetro);
  const missing = [
    fromIndex === null ? args.fromMetro : null,
    toIndex === null ? args.toMetro : null,
  ].filter((x): x is string => x !== null);
  if (missing.length > 0) {
    return {
      supported: false,
      reason: `No cost-of-living index for ${missing.join(" and ")}. No substitute figure is invented.`,
    };
  }
  const ratio = toIndex! / fromIndex!;
  return {
    supported: true,
    fromMetro: args.fromMetro,
    toMetro: args.toMetro,
    fromIndex: fromIndex!,
    toIndex: toIndex!,
    equivalentAmount: scale(args.amount, ratio),
    ratio,
    caveat: COL_CAVEAT,
  };
}
