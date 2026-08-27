import type { Axis, Money } from "./money";

/** The three published policies. λ is the share of the opening gap the employer closes. */
export type PolicyName = "assertive" | "balanced" | "conservative";

export const LAMBDA: Readonly<Record<PolicyName, number>> = {
  assertive: 0.35,
  balanced: 0.5,
  conservative: 0.65,
};

export interface UserPreferences {
  /** Target and minimum, per axis, in the SAME domain as the normalized offer. */
  readonly targetRecurring: Money | null;
  readonly minimumRecurring: Money | null;
  readonly targetOneTime: Money | null;
  readonly minimumOneTime: Money | null;
  /**
   * Equity has no user-anchored target in most engagements, so the C-axis ask is
   * derived from a published per-policy uplift instead. Stated here so the page
   * can name the assumption rather than implying the user chose it.
   */
  readonly equityUpliftByPolicy: Readonly<Record<PolicyName, number>> | null;
  /** Whether a hard RECURRING minimum may be satisfied by one-time cash or equity. */
  readonly allowSubstitution: boolean;
  readonly authorizeStretch: boolean;
  readonly bridgeYears: number;
  readonly riskPosture: PolicyName;
  readonly componentPriority: readonly Axis[];
}

export interface NormalizedOffer {
  /** base + fixed recurring + base × bonusPct × attainmentPrior */
  readonly recurringCash: Money;
  readonly oneTimeCash: Money;
  readonly baseSalary: Money;
  readonly fixedRecurring: Money;
  readonly bonusPct: number;
  readonly attainmentPrior: number;
  readonly equityUnits: number | null;
  readonly equityValue: Money | null;
  readonly equityValueState: "computed" | "equity_value_unknown" | "none";
}

export interface EvidenceInterval {
  readonly p25: Money;
  readonly p50: Money;
  readonly p75: Money;
  readonly n: number;
  /** How confident we are this evidence describes THIS role/level/geo. 0..1 */
  readonly mappingConfidence: number;
  readonly sourceKeys: readonly string[];
}

/**
 * What quantity a request is denominated in.
 *
 * An A-axis delta can be either BASE SALARY or EXPECTED RECURRING CASH, and those
 * are different numbers — the whole unit-discipline rule of the policy turns on
 * not confusing them. A consumer that cannot tell which it holds will render the
 * wrong figure, so the unit travels with the value.
 */
export type RequestUnit =
  | "base_salary"
  | "recurring_cash"
  | "one_time_cash"
  | "equity_units";

export interface ComponentRequest {
  readonly axis: Axis;
  readonly unit: RequestUnit;
  readonly label: string;
  /** The increase over what is already offered. */
  readonly delta: Money;
  /** What to actually ask for — delta PLUS what the offer already contains. */
  readonly absoluteAsk: Money;
  readonly rationale: string;
  readonly calculationId: string;
}

export type Verdict = "accept" | "counter" | "counter_hard" | "walk";

export type StrategyFailure =
  | "unallocated_opening_gap"
  | "no_evidence_supported_counter_reaches_minimum"
  | "contradictory_inputs"
  | "equity_value_unknown";

export interface AskLadderItem {
  readonly tier: "must_have" | "should_have" | "nice_to_have";
  /** Null for genuinely non-monetary asks — "get the bonus terms in writing". */
  readonly axis: Axis | null;
  readonly label: string;
  readonly detail: string;
}

/**
 * The NAMED rule that produced the verdict.
 *
 * A verdict the product cannot name is a verdict it cannot defend, and `walk` in
 * particular is only permitted under a named rule. Carrying it on the decision
 * keeps the customer brief and the operator console from disagreeing about why.
 */
export interface VerdictRule {
  readonly id: string;
  readonly name: string;
  readonly explanation: string;
}

/**
 * The Strategist's output is STRUCTURED, not prose. The eval suite asserts a
 * feasibility certificate over this object; prose is narrated from it afterwards.
 */
export interface StrategyDecision {
  readonly policyVersion: string;
  readonly verdict: Verdict;
  readonly verdictRule: VerdictRule;
  readonly selectedPolicy: PolicyName;
  readonly lambda: number;
  readonly openingAnchorRecurring: Money;
  readonly requestedBaseSalary: Money;
  readonly componentRequests: readonly ComponentRequest[];
  readonly askLadder: readonly AskLadderItem[];
  readonly constraintsApplied: readonly string[];
  readonly stretchAnchor: boolean;
  readonly failures: readonly StrategyFailure[];
  /** Evidence quality and ask aggressiveness are SEPARATE. Never merge them. */
  readonly evidenceConfidence: number;
  readonly policyAggressiveness: number;
  readonly uncertainties: readonly string[];
  readonly calculationIds: readonly string[];
  readonly evidenceIds: readonly string[];
  /** The market band the ask was reasoned against, carried so the brief can show it. */
  readonly evidenceInterval: EvidenceInterval | null;
}
