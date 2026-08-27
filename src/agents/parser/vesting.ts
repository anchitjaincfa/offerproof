/**
 * Building a VestingSchedule's tranches from what a letter actually says.
 *
 * Tranches are a curve, so an invented one is a wrong answer with a confident
 * shape. Two rules keep that from happening:
 *
 *   - Tranches are emitted only when the duration is known. A cliff with no
 *     stated total ("a one-year cliff applies") yields an EMPTY tranche list and
 *     an unresolved field, not a guessed four-year schedule.
 *   - The fractions must sum to 1. If a schedule read out of the document does
 *     not, the tranches are dropped rather than normalised, because a schedule
 *     that does not add up means we misread it.
 */

import {
  STANDARD_4Y_1Y_CLIFF,
  type VestingCadence,
  type VestingTranche,
} from "@/contracts/offer";

const FRACTION_TOLERANCE = 0.02;

export interface TrancheInput {
  readonly totalMonths: number | null;
  readonly cliffMonths: number | null;
  readonly cadence: VestingCadence;
  /** Share vesting at the cliff, when the letter states one ("25% after 12 months"). */
  readonly cliffFraction: number | null;
  /** An enumerated per-year schedule such as 10/20/30/40, as fractions of the grant. */
  readonly yearlyFractions: readonly number[] | null;
}

export interface TrancheResult {
  readonly tranches: readonly VestingTranche[];
  /** Null when a schedule could be built; otherwise why it could not. */
  readonly reason: string | null;
}

/** Whether the extracted shape is exactly the standard 4-year / 1-year-cliff vest. */
export function isStandardFourYear(input: TrancheInput): boolean {
  return (
    input.totalMonths === 48 &&
    input.cliffMonths === 12 &&
    input.cadence === "monthly" &&
    input.yearlyFractions === null &&
    (input.cliffFraction === null || Math.abs(input.cliffFraction - 0.25) < 0.001)
  );
}

export function buildTranches(input: TrancheInput): TrancheResult {
  const { totalMonths, cliffMonths, cadence, cliffFraction, yearlyFractions } = input;

  // An enumerated schedule is the most specific thing a letter can say, so it
  // wins over any inference from duration and cliff.
  if (yearlyFractions !== null && yearlyFractions.length > 0) {
    const sum = yearlyFractions.reduce((a, b) => a + b, 0);
    if (Math.abs(sum - 1) > FRACTION_TOLERANCE) {
      return {
        tranches: [],
        reason: `The per-year vesting percentages in the letter sum to ${Math.round(sum * 100)}%, not 100%, so the schedule could not be read reliably.`,
      };
    }
    return {
      tranches: yearlyFractions.map((fraction, i) => ({
        startMonth: (i + 1) * 12,
        endMonth: (i + 1) * 12,
        cadence: "annual" as const,
        fractionOfGrant: fraction,
      })),
      reason: null,
    };
  }

  if (totalMonths === null || totalMonths <= 0) {
    return {
      tranches: [],
      reason:
        "The letter does not state how long the grant vests over, so no vesting schedule could be constructed.",
    };
  }

  const cliff = cliffMonths ?? 0;
  if (cliff >= totalMonths) {
    return {
      tranches: [{ startMonth: totalMonths, endMonth: totalMonths, cadence: "custom", fractionOfGrant: 1 }],
      reason: null,
    };
  }

  if (cliff === 0) {
    return {
      tranches: [{ startMonth: 1, endMonth: totalMonths, cadence, fractionOfGrant: 1 }],
      reason: null,
    };
  }

  // The default reading: the cliff releases its time-proportional share unless
  // the letter states a different percentage, then the rest accrues on cadence.
  const atCliff = cliffFraction ?? cliff / totalMonths;
  if (atCliff <= 0 || atCliff > 1) {
    return { tranches: [], reason: "The stated cliff percentage is outside 0-100%." };
  }

  if (Math.abs(atCliff - 1) < 0.001) {
    return {
      tranches: [{ startMonth: cliff, endMonth: cliff, cadence: "custom", fractionOfGrant: 1 }],
      reason: null,
    };
  }

  return {
    tranches: [
      { startMonth: cliff, endMonth: cliff, cadence: "annual", fractionOfGrant: atCliff },
      { startMonth: cliff + 1, endMonth: totalMonths, cadence, fractionOfGrant: 1 - atCliff },
    ],
    reason: null,
  };
}

/** The standard schedule, with acceleration filled in from the document. */
export function standardSchedule(acceleration: "none" | "single_trigger" | "double_trigger" | "unknown") {
  return { ...STANDARD_4Y_1Y_CLIFF, acceleration };
}

/**
 * Whether a schedule delivers materially less than an even share in year one.
 * Derived from the tranches rather than stored as a flag, so it stays true to
 * whatever curve was actually read.
 */
export function isBackloaded(totalMonths: number, tranches: readonly VestingTranche[]): boolean {
  if (tranches.length === 0 || totalMonths <= 12) return false;
  const evenShare = 12 / totalMonths;
  let firstYear = 0;
  for (const t of tranches) {
    if (t.startMonth > 12) continue;
    if (t.endMonth <= 12) {
      firstYear += t.fractionOfGrant;
      continue;
    }
    // Partially inside year one; apportion by month count.
    const span = t.endMonth - t.startMonth + 1;
    const inside = 12 - t.startMonth + 1;
    firstYear += t.fractionOfGrant * (inside / span);
  }
  return firstYear < evenShare - 0.03;
}

/** Total of the tranche fractions, for validation and display. */
export function totalFraction(tranches: readonly VestingTranche[]): number {
  return tranches.reduce((a, t) => a + t.fractionOfGrant, 0);
}
