import type { Money } from "@/contracts/money";
import type { EvidenceInterval, NormalizedOffer, UserPreferences } from "@/contracts/policy";
import type { OfferCompleteness } from "@/domain/normalize/normalize";
import { add, divideBy, scale, sub } from "@/domain/money/money";

export type CeilingPercentile = "p50" | "p75";

/**
 * Market evidence, expressed in the domain each figure NATURALLY lives in.
 *
 * `baseSalary` is a BASE SALARY distribution. It is NOT recurring cash and must
 * never be compared against a recurring-cash ask without being lifted first —
 * see `liftBaseToRecurring`. Getting this wrong understates every ceiling by the
 * entire expected-bonus term.
 */
export interface EvidenceCeilings {
  readonly baseSalary: EvidenceInterval | null;
  /** One-time cash pool (signing + buyout) distribution. */
  readonly oneTimeCash: EvidenceInterval | null;
  /**
   * A LABELLED risk-adjusted NPV per equity unit. Present only when a defensible
   * conversion exists; when absent, equity is never used to absorb a gap, because
   * converting units to dollars without a basis is exactly the fabrication this
   * product exists to avoid.
   */
  readonly equityNpvPerUnit: Money | null;
  readonly equityUnitsCeiling: number | null;
  readonly ceilingPercentile?: CeilingPercentile;
}

/**
 * The NEW employer's cash mechanics. Defaults are read off the normalized offer,
 * which is by definition the new employer's. An override exists for the case where
 * the plan document differs from what the letter quoted.
 */
export interface EmployerMechanics {
  readonly bonusPct: number;
  readonly attainmentPrior: number;
  readonly fixedRecurring: Money;
}

/**
 * The CURRENT employer's numbers. These belong to BATNA analysis and narrative only.
 * The allocation never reads this object — a current-employer bonus percentage
 * applied to a new-employer ask produces a number that is wrong in both directions.
 */
export interface BatnaContext {
  readonly currentEmployerBonusPct?: number;
  readonly currentEmployerAttainmentPrior?: number;
  readonly currentEmployerRecurring?: Money | null;
  readonly competingOfferRecurring?: Money | null;
}

export interface UpsideRequest {
  readonly requested: boolean;
  /** A user-stated upside number. Never derived from the lambda formula. */
  readonly userStatedTargetRecurring?: Money | null;
}

export interface Disqualifier {
  readonly key: string;
  readonly detail: string;
}

export interface PolicyInputs {
  readonly offer: NormalizedOffer;
  readonly prefs: UserPreferences;
  readonly evidence: EvidenceCeilings;
  readonly mechanics?: EmployerMechanics | null;
  readonly upside?: UpsideRequest | null;
  readonly hardDisqualifiers?: readonly Disqualifier[];
  readonly walkOverride?: { readonly reason: string } | null;
  readonly batna?: BatnaContext | null;
  /**
   * What the normalizer could not price. An unpriced component is not a zero, so
   * the totals it touches are lower bounds and the gap computed from them is an
   * UPPER bound. Left absent, the offer is assumed fully priced.
   */
  readonly completeness?: OfferCompleteness | null;
}

/** An offer with nothing missing — the default when a caller supplies no completeness. */
export const FULLY_PRICED: OfferCompleteness = {
  unknownComponentKinds: [],
  recurringCashIsLowerBound: false,
  oneTimeCashIsLowerBound: false,
  isFullyPriced: true,
};

/** Mechanics of the NEW employer. Never the current one's. */
export function newEmployerMechanics(inputs: PolicyInputs): EmployerMechanics {
  if (inputs.mechanics) return inputs.mechanics;
  return {
    bonusPct: inputs.offer.bonusPct,
    attainmentPrior: inputs.offer.attainmentPrior,
    fixedRecurring: inputs.offer.fixedRecurring,
  };
}

/** 1 + bonusPct x attainmentPrior — the factor that maps base into recurring cash. */
export function grossUpFactor(m: EmployerMechanics): number {
  return 1 + m.bonusPct * m.attainmentPrior;
}

/**
 * UNIT DISCIPLINE, direction 1: a disclosed employer ceiling is a BASE SALARY
 * number; an ask is EXPECTED RECURRING CASH. Comparing them directly is a
 * category error, so lift the ceiling into the recurring domain first.
 */
export function liftBaseToRecurring(base: Money, m: EmployerMechanics): Money {
  return add(scale(base, grossUpFactor(m)), m.fixedRecurring);
}

/**
 * UNIT DISCIPLINE, direction 2: a recurring-cash ask is not a number a recruiter
 * can put in a requisition. Push it back down to a requestable base.
 * Uses divideBy, never scale(x, 1/factor) — the reciprocal rounds first and leaks.
 */
export function pushRecurringToBase(recurring: Money, m: EmployerMechanics): Money {
  return divideBy(sub(recurring, m.fixedRecurring), grossUpFactor(m));
}

export function percentileOf(interval: EvidenceInterval, which: CeilingPercentile): Money {
  return which === "p50" ? interval.p50 : interval.p75;
}

/**
 * Evidence confidence: how well the market data describes THIS role, level and geo.
 * It is a property of the DATA. It must never be blended with how aggressively the
 * policy chose to ask — those two numbers answer different questions and a merged
 * score can only mislead.
 */
export function evidenceConfidenceOf(evidence: EvidenceCeilings): number {
  const intervals = [evidence.baseSalary, evidence.oneTimeCash].filter(
    (x): x is EvidenceInterval => x !== null,
  );
  if (intervals.length === 0) return 0;
  const scored = intervals.map((i) => {
    // A tight mapping over a thin sample is still thin. n=30 is the point at which
    // sample size stops being the binding weakness in the estimate.
    const sampleSufficiency = Math.min(1, Math.max(0, i.n) / 30);
    return Math.max(0, Math.min(1, i.mappingConfidence)) * sampleSufficiency;
  });
  return round4(scored.reduce((a, b) => a + b, 0) / scored.length);
}

const AGGRESSIVENESS_BASE: Readonly<Record<UserPreferences["riskPosture"], number>> = {
  conservative: 0.25,
  balanced: 0.5,
  assertive: 0.8,
};

/**
 * Policy aggressiveness: how far past the midpoint this ask reaches. It is a
 * property of the CHOICE, not the data. Independent of evidenceConfidence.
 */
export function policyAggressivenessOf(prefs: UserPreferences, stretchAnchor: boolean): number {
  return round4(Math.min(1, AGGRESSIVENESS_BASE[prefs.riskPosture] + (stretchAnchor ? 0.15 : 0)));
}

function round4(x: number): number {
  return Math.round(x * 10_000) / 10_000;
}

export const NO_EVIDENCE: EvidenceCeilings = {
  baseSalary: null,
  oneTimeCash: null,
  equityNpvPerUnit: null,
  equityUnitsCeiling: null,
};
