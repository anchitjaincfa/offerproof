import type { Money } from "@/contracts/money";
import type { VestingSchedule } from "@/contracts/offer";

/**
 * Every number this module produces travels with the assumptions that made it.
 * An equity valuation without its assumptions is not a valuation, it is a rumour.
 */
export interface Assumption {
  readonly key: string;
  readonly value: string;
  readonly why: string;
}

export interface Valued<T> {
  readonly value: T;
  readonly assumptions: readonly Assumption[];
  readonly caveats: readonly string[];
}

export function valued<T>(
  value: T,
  assumptions: readonly Assumption[],
  caveats: readonly string[] = [],
): Valued<T> {
  return { value, assumptions, caveats };
}

export type ScenarioName = "bear" | "base" | "bull";

export interface ScenarioInputs {
  /** Compound annual growth applied to the per-unit price. May be negative. */
  readonly annualGrowth: number;
  /** Probability the grant is worth anything at all at the horizon, 0..1. */
  readonly survivalProbability: number;
}

export type ScenarioSet = Readonly<Record<ScenarioName, ScenarioInputs>>;

/** A deliberately unflattering default. Most private grants do not print. */
export const DEFAULT_SCENARIOS: ScenarioSet = {
  bear: { annualGrowth: -0.35, survivalProbability: 0.35 },
  base: { annualGrowth: 0.1, survivalProbability: 0.7 },
  bull: { annualGrowth: 0.45, survivalProbability: 0.95 },
};

export interface NpvInputs {
  readonly units: number;
  /** A DEFENSIBLE per-unit basis: a 409A or a public market price. Never preferred. */
  readonly basisPerUnit: Money;
  readonly strikePerUnit: Money | null;
  readonly instrument: "RSU" | "ISO" | "NSO" | "options_unspecified";
  readonly vesting: VestingSchedule;
  readonly years: number;
  /** Annual dilution from later rounds, expressed as a fraction of ownership lost. */
  readonly annualDilution: number;
  /** Personal discount rate. Illiquid private paper is not a Treasury bill. */
  readonly discountRate: number;
  readonly scenarios?: ScenarioSet;
}
