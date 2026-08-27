/**
 * The demo policy engine.
 *
 * Everything here is deterministic arithmetic over `Money` (integer micros), and
 * everything it returns is plain-JSON serializable — no `bigint` crosses the
 * server/client boundary, so a client component can switch policies without the
 * page having to re-fetch anything.
 *
 * All three policies are computed up front. The switcher is therefore a real
 * recomputation shown three ways, not a fake control.
 */
import type { Axis, Money } from "@/contracts/money";
import { LAMBDA, type PolicyName, type UserPreferences, type Verdict } from "@/contracts/policy";
import { POLICY_VERSION } from "@/contracts/version";
import {
  ZERO,
  add,
  atLeastZero,
  cmp,
  divideBy,
  formatUSD,
  scale,
  sub,
  toUnits,
} from "@/domain/money/money";

/* ------------------------------------------------------------------ */
/* Serializable money                                                  */
/* ------------------------------------------------------------------ */

export interface Amount {
  /** Major units, for arithmetic in the view only. Never for money math. */
  readonly usd: number;
  /** "$259,840" */
  readonly text: string;
  /** "$260K" */
  readonly compact: string;
  /** "$264,061.54" — used where the cents are the point. */
  readonly exact: string;
}

const EXACT = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function amount(m: Money): Amount {
  return {
    usd: toUnits(m),
    text: formatUSD(m),
    compact: formatUSD(m, { compact: true }),
    exact: EXACT.format(toUnits(m)),
  };
}

/* ------------------------------------------------------------------ */
/* Inputs                                                              */
/* ------------------------------------------------------------------ */

export interface EngineInput {
  readonly baseSalary: Money;
  readonly bonusPct: number;
  readonly attainmentPrior: number;
  readonly fixedRecurring: Money;
  readonly oneTimeCash: Money;
  readonly equityUnits: number | null;
  readonly equityQuotedValue: Money | null;
  readonly equityQuotedBasis: "preferred_price" | "409a" | "public_market" | "unstated" | null;
  readonly disclosedBaseCeiling: Money | null;
  readonly prefs: UserPreferences;
  /** Fixture-level, and deliberately independent of the policy. 0..1 */
  readonly evidenceConfidence: number;
}

/* ------------------------------------------------------------------ */
/* View model                                                          */
/* ------------------------------------------------------------------ */

export interface AxisRequestView {
  readonly axis: Axis;
  readonly axisLabel: string;
  readonly label: string;
  readonly delta: Amount;
  readonly absoluteAsk: Amount;
  readonly current: Amount;
  readonly unit: string;
  readonly rationale: string;
  readonly calculationId: string;
  readonly flag: string | null;
}

export interface LadderItemView {
  readonly tier: "must_have" | "should_have" | "nice_to_have";
  readonly axis: Axis | null;
  readonly label: string;
  readonly detail: string;
}

export interface NormalizationView {
  readonly baseSalary: Amount;
  readonly bonusPct: number;
  readonly attainmentPrior: number;
  readonly bonusCredited: Amount;
  readonly fixedRecurring: Amount;
  readonly recurringCash: Amount;
  readonly oneTimeCash: Amount;
  readonly multiplier: number;
}

export interface PolicyView {
  readonly policy: PolicyName;
  readonly policyLabel: string;
  readonly lambda: number;
  readonly policyVersion: string;

  readonly verdict: Verdict;
  readonly verdictLabel: string;
  readonly ruleId: string;
  readonly ruleName: string;
  readonly ruleStatement: string;

  readonly targetRecurring: Amount;
  readonly minimumRecurring: Amount;
  readonly targetGap: Amount;
  readonly openingImprovement: Amount;
  readonly openingAnchorRecurring: Amount;

  /** The two numbers that must never be conflated. */
  readonly requestedBaseSalary: Amount;
  readonly expectedRecurringCash: Amount;

  readonly liftedCeiling: Amount | null;
  readonly ceilingBinds: boolean;
  readonly residualRecurring: Amount;

  readonly requests: readonly AxisRequestView[];
  readonly ladder: readonly LadderItemView[];
  readonly constraintsApplied: readonly string[];
  readonly uncertainties: readonly string[];

  /** Two meters. Separate on purpose, and never averaged together. */
  readonly evidenceConfidence: number;
  readonly policyAggressiveness: number;

  readonly totalRecurringUpliftPct: number;
}

export interface BriefComputation {
  readonly normalization: NormalizationView;
  readonly byPolicy: Readonly<Record<PolicyName, PolicyView>>;
}

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

const POLICY_LABEL: Readonly<Record<PolicyName, string>> = {
  assertive: "Assertive",
  balanced: "Balanced",
  conservative: "Conservative",
};

const VERDICT_LABEL: Readonly<Record<Verdict, string>> = {
  accept: "Accept",
  counter: "Counter",
  counter_hard: "Counter — hard",
  walk: "Walk",
};

const AXIS_LABEL: Readonly<Record<Axis, string>> = {
  A_recurring_cash: "A · Recurring cash",
  B_one_time_cash: "B · One-time cash",
  C_equity: "C · Equity",
};

/** How much of the grant we ask to add, by posture. Published, not improvised. */
const EQUITY_UPLIFT: Readonly<Record<PolicyName, number>> = {
  assertive: 0.25,
  balanced: 0.15,
  conservative: 0.1,
};

export function normalize(input: EngineInput): { recurringCash: Money; multiplier: number; bonusCredited: Money } {
  const bonusCredited = scale(input.baseSalary, input.bonusPct * input.attainmentPrior);
  const recurringCash = add(add(input.baseSalary, input.fixedRecurring), bonusCredited);
  const multiplier = 1 + input.bonusPct * input.attainmentPrior;
  return { recurringCash, multiplier, bonusCredited };
}

function planOne(input: EngineInput, policy: PolicyName, recurringCash: Money, multiplier: number): PolicyView {
  const lambda = LAMBDA[policy];
  const prefs = input.prefs;
  const target = prefs.targetRecurring ?? recurringCash;
  const minimum = prefs.minimumRecurring ?? recurringCash;

  const constraints: string[] = [];
  const uncertainties: string[] = [];

  // 1. The gap, and the opening improvement that survives a λ concession.
  const targetGap = atLeastZero(sub(target, recurringCash));
  const openingImprovement = targetGap.micros === 0n ? ZERO : divideBy(targetGap, lambda);
  const anchor = add(recurringCash, openingImprovement);

  // 2. THE UNIT RULE. A disclosed ceiling is a BASE number. Lift it into the
  //    recurring-cash domain before it is allowed to constrain anything.
  let liftedCeiling: Money | null = null;
  if (input.disclosedBaseCeiling) {
    liftedCeiling = scale(input.disclosedBaseCeiling, multiplier);
    constraints.push(
      `unit_rule · disclosed base ceiling ${formatUSD(input.disclosedBaseCeiling)} lifted to recurring domain at ×${multiplier.toFixed(2)} → ${formatUSD(liftedCeiling)}`,
    );
  }

  const ceilingBinds = liftedCeiling !== null && cmp(anchor, liftedCeiling) === 1;
  const expectedRecurring = ceilingBinds && liftedCeiling ? liftedCeiling : anchor;
  if (ceilingBinds) {
    constraints.push("recurring_ask_capped_at_disclosed_ceiling");
  }

  // 3. The requested BASE is the recurring ask divided back down by the same
  //    multiplier. It is a different number in a different unit.
  const requestedBase = divideBy(expectedRecurring, multiplier);

  // 4. Residual — what the cap refused to carry.
  const residual = atLeastZero(sub(anchor, expectedRecurring));

  // 5. Residual routes to one-time cash, bridged over the user's stated horizon.
  const bridgeYears = Math.max(1, prefs.bridgeYears);
  let oneTimeDelta: Money;
  if (residual.micros > 0n && prefs.allowSubstitution) {
    oneTimeDelta = scale(residual, bridgeYears);
    constraints.push(`residual_routed_to_one_time_cash · ${bridgeYears}-year bridge`);
  } else {
    const t = prefs.targetOneTime;
    oneTimeDelta = t ? atLeastZero(sub(t, input.oneTimeCash)) : ZERO;
    if (residual.micros > 0n && !prefs.allowSubstitution) {
      constraints.push("substitution_declined · residual left unallocated by your instruction");
      uncertainties.push(
        `You declined one-time substitution, so ${formatUSD(residual)} of the opening anchor has nowhere to go and is not asked for.`,
      );
    }
  }
  const oneTimeAbsolute = add(input.oneTimeCash, oneTimeDelta);
  if (prefs.targetOneTime && cmp(oneTimeAbsolute, prefs.targetOneTime) === 1) {
    uncertainties.push(
      `The one-time ask of ${formatUSD(oneTimeAbsolute)} runs past the ${formatUSD(prefs.targetOneTime)} you named, because the base ceiling forced the residual here. Confirm you are comfortable asking for it.`,
    );
  }

  if (!prefs.authorizeStretch) {
    constraints.push("stretch_anchor_not_authorized · the anchor is the policy number, not above it");
  }

  // 6. Equity.
  const equityUplift = EQUITY_UPLIFT[policy];
  const equityCurrent = input.equityQuotedValue;
  const equityDelta = equityCurrent ? scale(equityCurrent, equityUplift) : ZERO;
  const equityAbsolute = equityCurrent ? add(equityCurrent, equityDelta) : ZERO;
  if (input.equityQuotedBasis === "preferred_price") {
    uncertainties.push(
      "The grant is quoted at the preferred price, so its value to you cannot be computed. The equity ask is stated in units, not dollars.",
    );
  }

  // 7. Verdict. Substitution counts toward feasibility only if the user allowed it.
  const bridgedEquivalent = prefs.allowSubstitution
    ? add(expectedRecurring, divideBy(oneTimeDelta, bridgeYears))
    : expectedRecurring;

  let verdict: Verdict;
  let ruleId: string;
  let ruleName: string;
  let ruleStatement: string;
  if (cmp(recurringCash, target) >= 0) {
    verdict = "accept";
    ruleId = "R-01";
    ruleName = "offer_meets_stated_target";
    ruleStatement = `Recurring cash of ${formatUSD(recurringCash)} already meets the ${formatUSD(target)} target you set.`;
  } else if (cmp(recurringCash, minimum) >= 0) {
    verdict = "counter";
    ruleId = "R-02";
    ruleName = "offer_between_minimum_and_target";
    ruleStatement = `Recurring cash of ${formatUSD(recurringCash)} clears your ${formatUSD(minimum)} minimum but falls ${formatUSD(sub(target, recurringCash))} short of your ${formatUSD(target)} target.`;
  } else if (cmp(bridgedEquivalent, minimum) >= 0) {
    verdict = "counter_hard";
    ruleId = "R-03";
    ruleName = "offer_below_stated_minimum_feasible_path";
    ruleStatement = `Recurring cash of ${formatUSD(recurringCash)} is below the ${formatUSD(minimum)} minimum you set, and a counter within the disclosed ceiling reaches ${formatUSD(bridgedEquivalent)}. There is a path; it requires you to actually ask.`;
  } else {
    verdict = "walk";
    ruleId = "R-04";
    ruleName = "no_feasible_ask_reaches_stated_minimum";
    ruleStatement = `No ask this policy can support reaches the ${formatUSD(minimum)} minimum you set. The best available lands at ${formatUSD(bridgedEquivalent)}.`;
  }

  // 8. Requests, per axis.
  const requests: AxisRequestView[] = [
    {
      axis: "A_recurring_cash",
      axisLabel: AXIS_LABEL.A_recurring_cash,
      label: "Base salary",
      delta: amount(sub(requestedBase, input.baseSalary)),
      absoluteAsk: amount(requestedBase),
      current: amount(input.baseSalary),
      unit: "per year, base only",
      rationale: ceilingBinds
        ? "Taken to the top of the band the recruiter disclosed. Asking above a stated ceiling spends credibility for nothing."
        : "The opening anchor expressed back in base-salary units.",
      calculationId: `calc.base.${policy}`,
      flag: ceilingBinds ? "At the disclosed ceiling" : null,
    },
    {
      axis: "A_recurring_cash",
      axisLabel: AXIS_LABEL.A_recurring_cash,
      label: "Recurring cash (base + credited bonus)",
      delta: amount(sub(expectedRecurring, recurringCash)),
      absoluteAsk: amount(expectedRecurring),
      current: amount(recurringCash),
      unit: `per year, incl. bonus at ${(input.bonusPct * 100).toFixed(0)}% × ${input.attainmentPrior.toFixed(2)} prior`,
      rationale:
        "This is what the base ask is worth once the bonus is credited at our published attainment prior. It is not a salary figure and must not be quoted as one.",
      calculationId: `calc.recurring.${policy}`,
      flag: null,
    },
    {
      axis: "B_one_time_cash",
      axisLabel: AXIS_LABEL.B_one_time_cash,
      label: "Signing bonus",
      delta: amount(oneTimeDelta),
      absoluteAsk: amount(oneTimeAbsolute),
      current: amount(input.oneTimeCash),
      unit: "one-time, paid on start",
      rationale: residual.micros > 0n && prefs.allowSubstitution
        ? `Carries the ${formatUSD(residual)} the base ceiling refused, across the ${bridgeYears}-year bridge you authorised. One-time cash does not compound; this is a bridge, not a raise.`
        : "Brought up to the one-time figure you named.",
      calculationId: `calc.onetime.${policy}`,
      flag: residual.micros > 0n && prefs.allowSubstitution ? "Carries the capped residual" : null,
    },
    {
      axis: "C_equity",
      axisLabel: AXIS_LABEL.C_equity,
      label: "Equity grant (4-year total)",
      delta: amount(equityDelta),
      absoluteAsk: amount(equityAbsolute),
      current: amount(equityCurrent ?? ZERO),
      unit: "grant value over the full vest",
      rationale: `A ${(equityUplift * 100).toFixed(0)}% uplift on the quoted grant. You ranked equity second, and equity is the axis with the most give once base is capped.`,
      calculationId: `calc.equity.${policy}`,
      flag: null,
    },
  ];

  const ladder: LadderItemView[] = [
    {
      tier: "must_have",
      axis: "A_recurring_cash",
      label: `Base salary at ${formatUSD(requestedBase)}`,
      detail: `Recurring cash of ${formatUSD(expectedRecurring)}. This is the item that clears your ${formatUSD(minimum)} minimum. If it does not move, nothing else on this list rescues the offer.`,
    },
    {
      tier: "must_have",
      axis: null,
      label: "Bonus terms in writing",
      detail:
        "The target bonus is discretionary in the letter. Ask for the payout history of the last two cycles, or for a guaranteed first-year floor. An unwritten bonus is not compensation.",
    },
    {
      tier: "should_have",
      axis: "B_one_time_cash",
      label: `Signing bonus at ${formatUSD(oneTimeAbsolute)}`,
      detail: `Up ${formatUSD(oneTimeDelta)}. Also ask for the 12-month clawback to be reduced to 6 months or prorated monthly — given the disclosed restructuring, a full-repayment clause is the term most likely to hurt you.`,
    },
    {
      tier: "should_have",
      axis: "C_equity",
      label: `Equity grant at ${formatUSD(equityAbsolute)}`,
      detail: `Up ${formatUSD(equityDelta)}. Trade this away last: it is the axis you ranked second and the one the recruiter has most discretion over.`,
    },
    {
      tier: "nice_to_have",
      axis: "C_equity",
      label: "Vesting cliff shortened to 6 months",
      detail: "Quarterly vesting from month 6 rather than a 12-month cliff. Costs the employer nothing in headline value and materially reduces your exposure to a further reduction cycle.",
    },
    {
      tier: "nice_to_have",
      axis: null,
      label: "Severance floor in writing",
      detail:
        "A written three-month severance floor for a no-cause termination inside 18 months. Ask plainly; the filings make the reason obvious and you do not need to say it out loud.",
    },
  ];

  const aggressiveness = (LAMBDA.conservative - lambda) / (LAMBDA.conservative - LAMBDA.assertive);
  const upliftPct =
    toUnits(recurringCash) === 0 ? 0 : (toUnits(expectedRecurring) - toUnits(recurringCash)) / toUnits(recurringCash);

  return {
    policy,
    policyLabel: POLICY_LABEL[policy],
    lambda,
    policyVersion: POLICY_VERSION,
    verdict,
    verdictLabel: VERDICT_LABEL[verdict],
    ruleId,
    ruleName,
    ruleStatement,
    targetRecurring: amount(target),
    minimumRecurring: amount(minimum),
    targetGap: amount(targetGap),
    openingImprovement: amount(openingImprovement),
    openingAnchorRecurring: amount(anchor),
    requestedBaseSalary: amount(requestedBase),
    expectedRecurringCash: amount(expectedRecurring),
    liftedCeiling: liftedCeiling ? amount(liftedCeiling) : null,
    ceilingBinds,
    residualRecurring: amount(residual),
    requests,
    ladder,
    constraintsApplied: constraints,
    uncertainties,
    evidenceConfidence: input.evidenceConfidence,
    policyAggressiveness: Math.min(1, Math.max(0, aggressiveness)),
    totalRecurringUpliftPct: upliftPct,
  };
}

export function computeBrief(input: EngineInput): BriefComputation {
  const { recurringCash, multiplier, bonusCredited } = normalize(input);
  return {
    normalization: {
      baseSalary: amount(input.baseSalary),
      bonusPct: input.bonusPct,
      attainmentPrior: input.attainmentPrior,
      bonusCredited: amount(bonusCredited),
      fixedRecurring: amount(input.fixedRecurring),
      recurringCash: amount(recurringCash),
      oneTimeCash: amount(input.oneTimeCash),
      multiplier,
    },
    byPolicy: {
      assertive: planOne(input, "assertive", recurringCash, multiplier),
      balanced: planOne(input, "balanced", recurringCash, multiplier),
      conservative: planOne(input, "conservative", recurringCash, multiplier),
    },
  };
}
