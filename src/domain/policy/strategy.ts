import type { Money } from "@/contracts/money";
import type {
  ComponentRequest,
  PolicyName,
  StrategyDecision,
  StrategyFailure,
  Verdict,
  VerdictRule,
} from "@/contracts/policy";
import { POLICY_VERSION } from "@/contracts/version";
import { add, cmp, divideBy, formatUSD, sub } from "@/domain/money/money";
import { timesCount } from "@/domain/quantity/count";
import { type Allocation, allocate } from "./allocation";
import { CALC, CONSTRAINT } from "./constraints";
import {
  FULLY_PRICED,
  type PolicyInputs,
  evidenceConfidenceOf,
  policyAggressivenessOf,
  pushRecurringToBase,
} from "./inputs";
import { buildAskLadder } from "./ladder";
import { VERDICT_RULES } from "./verdict-rules";

/**
 * Published per-policy equity uplift, used when the caller supplies no table.
 *
 * Equity has no user-anchored target in most engagements, so the C-axis ask has
 * to come from somewhere. It comes from here — and whenever it does, a constraint
 * says so, because a default the user never chose must never be presented as
 * their preference.
 */
export const DEFAULT_EQUITY_UPLIFT: Readonly<Record<PolicyName, number>> = {
  conservative: 0.1,
  balanced: 0.2,
  assertive: 0.35,
};

/**
 * Express a package as an annual recurring-equivalent number, for MINIMUM checks only.
 *
 * A hard recurring minimum is a statement about what lands in a paycheck every year.
 * One-time cash and equity do not do that, so they count toward it only when the user
 * has explicitly said they may (`allowSubstitution`). Substituting by default is how a
 * tool talks someone into a permanent pay cut in exchange for a signing bonus.
 */
function recurringEquivalent(args: {
  recurring: Money;
  oneTime: Money;
  equityValue: Money | null;
  allowSubstitution: boolean;
  bridgeYears: number;
}): Money {
  if (!args.allowSubstitution) return args.recurring;
  let total = add(args.recurring, divideBy(args.oneTime, args.bridgeYears));
  if (args.equityValue) total = add(total, divideBy(args.equityValue, args.bridgeYears));
  return total;
}

function uniqueSorted(xs: readonly string[]): readonly string[] {
  return [...new Set(xs)].sort();
}

interface VerdictOutcome {
  readonly verdict: Verdict;
  readonly rule: VerdictRule;
}

function pickVerdict(args: {
  inputs: PolicyInputs;
  offerBelowMinimum: boolean;
  counterReachesMinimum: boolean;
  hasAsk: boolean;
  stretchAnchor: boolean;
  fullyPriced: boolean;
  constraints: string[];
}): VerdictOutcome {
  const { inputs, offerBelowMinimum, counterReachesMinimum, hasAsk, stretchAnchor, constraints } = args;

  // "walk" is only ever reachable through a NAMED rule. There is no vibes path to it.
  if (inputs.walkOverride) {
    constraints.push(CONSTRAINT.WALK_OVERRIDE);
    return { verdict: "walk", rule: VERDICT_RULES.EXPLICIT_OVERRIDE };
  }
  const disqualifiers = inputs.hardDisqualifiers ?? [];
  if (disqualifiers.length > 0) {
    for (const d of [...disqualifiers].sort((a, b) => a.key.localeCompare(b.key))) {
      constraints.push(`${CONSTRAINT.WALK_DISQUALIFIER}:${d.key}`);
    }
    return { verdict: "walk", rule: VERDICT_RULES.HARD_DISQUALIFIER };
  }
  if (offerBelowMinimum && !counterReachesMinimum) {
    constraints.push(CONSTRAINT.WALK_BELOW_MINIMUM);
    return { verdict: "walk", rule: VERDICT_RULES.BELOW_MINIMUM_NO_PATH };
  }
  if (offerBelowMinimum) return { verdict: "counter_hard", rule: VERDICT_RULES.BELOW_MINIMUM_FEASIBLE };
  if (stretchAnchor) return { verdict: "counter_hard", rule: VERDICT_RULES.STRETCH_BEYOND_EVIDENCE };
  if (hasAsk) return { verdict: "counter", rule: VERDICT_RULES.WITHIN_BAND_COUNTER };
  if (inputs.offer.equityValueState === "equity_value_unknown") {
    return { verdict: "counter", rule: VERDICT_RULES.EQUITY_BASIS_MISSING };
  }
  // An offer with an unpriced component cannot be accepted, because nobody yet
  // knows what is being accepted. The counter is a request for the number.
  if (!args.fullyPriced) return { verdict: "counter", rule: VERDICT_RULES.UNPRICED_COMPONENTS };
  return { verdict: "accept", rule: VERDICT_RULES.ACCEPT_AT_OR_ABOVE_TARGET };
}

/**
 * Turn an allocation into the structured decision the rest of the system narrates from.
 *
 * Nothing downstream may recompute a number that appears here; prose is generated
 * FROM this object, so any figure a customer reads is a figure this function produced.
 */
export function decideStrategy(inputs: PolicyInputs): StrategyDecision {
  const { offer, prefs, evidence } = inputs;
  const allocation: Allocation = allocate(inputs);
  const constraints: string[] = [...allocation.constraints];
  const failures: StrategyFailure[] = [];
  const uncertainties: string[] = [];
  const calculationIds: string[] = [CALC.TARGET_GAP, CALC.REQUESTED_BASE];
  const bridgeYears = prefs.bridgeYears;

  if (allocation.mode === "target_recovery") calculationIds.push(CALC.OPENING_IMPROVEMENT, CALC.DELTA_A);
  if (allocation.mode === "upside") calculationIds.push(CALC.UPSIDE);
  if (allocation.deltaB.micros > 0n) calculationIds.push(CALC.DELTA_B);
  if (allocation.deltaCUnits > 0) calculationIds.push(CALC.DELTA_C);

  // --- Contradictory inputs, checked in the SAME domain ------------------------
  const T = prefs.targetRecurring;
  const M = prefs.minimumRecurring;
  if (T && M && cmp(M, T) > 0) {
    failures.push("contradictory_inputs");
    constraints.push(CONSTRAINT.MINIMUM_ABOVE_TARGET);
    uncertainties.push(
      `The stated recurring minimum (${formatUSD(M)}) exceeds the stated recurring target (${formatUSD(T)}). ` +
        "Both cannot be satisfied; the minimum is treated as binding and the target as advisory.",
    );
  }
  if (prefs.targetOneTime && prefs.minimumOneTime && cmp(prefs.minimumOneTime, prefs.targetOneTime) > 0) {
    failures.push("contradictory_inputs");
    constraints.push(CONSTRAINT.MINIMUM_ABOVE_TARGET);
  }

  // --- What the offer does not price -------------------------------------------
  const completeness = inputs.completeness ?? FULLY_PRICED;
  if (!completeness.isFullyPriced) {
    constraints.push(CONSTRAINT.OFFER_NOT_FULLY_PRICED);
    for (const kind of completeness.unknownComponentKinds) {
      constraints.push(`${CONSTRAINT.OFFER_NOT_FULLY_PRICED}:${kind}`);
    }
    uncertainties.push(
      `The offer names ${completeness.unknownComponentKinds.join(", ")} without a parseable amount. ` +
        "Those components are counted as zero in every total below and are NOT known to be zero. " +
        "Get the figures before treating any gap here as real.",
    );
    if (completeness.recurringCashIsLowerBound) {
      constraints.push(CONSTRAINT.RECURRING_IS_LOWER_BOUND);
      uncertainties.push(
        "Recurring cash is a LOWER bound, so the target gap and every ask derived from it are UPPER bounds.",
      );
    }
    if (completeness.oneTimeCashIsLowerBound) constraints.push(CONSTRAINT.ONE_TIME_IS_LOWER_BOUND);
  }

  if (offer.equityValueState === "equity_value_unknown") {
    failures.push("equity_value_unknown");
    constraints.push(CONSTRAINT.EQUITY_VALUE_UNKNOWN);
    uncertainties.push(
      "The equity grant has no defensible valuation basis, so it is excluded from every total in this decision.",
    );
  }
  if (allocation.unallocatedResidual.micros > 0n) failures.push("unallocated_opening_gap");

  // --- The asks ----------------------------------------------------------------
  let askRecurring = add(offer.recurringCash, allocation.deltaA);
  let askOneTime = add(offer.oneTimeCash, allocation.deltaB);
  const offeredUnits = offer.equityUnits ?? 0;
  let stretchAnchor = allocation.stretchApplied.micros > 0n;

  // --- C axis: gap-driven units, floored by the published policy uplift --------
  // The uplift is NOT part of the gap allocation and deliberately sits outside the
  // sum invariant: it answers "what does this policy ask for on equity", not
  // "how is the recurring gap closed".
  const upliftTable = prefs.equityUpliftByPolicy ?? DEFAULT_EQUITY_UPLIFT;
  const upliftRate = upliftTable[prefs.riskPosture];
  let upliftUnits = 0;
  if (offeredUnits > 0 && upliftRate > 0) {
    const target = Math.round(offeredUnits * upliftRate);
    upliftUnits = Math.max(0, target - allocation.deltaCUnits);
    if (upliftUnits > 0) {
      calculationIds.push(CALC.EQUITY_UPLIFT);
      constraints.push(
        prefs.equityUpliftByPolicy ? CONSTRAINT.EQUITY_UPLIFT_FROM_PREFS : CONSTRAINT.EQUITY_UPLIFT_DEFAULT,
      );
      if (!prefs.equityUpliftByPolicy) {
        uncertainties.push(
          `The equity ask uses Offerproof's published ${prefs.riskPosture} uplift of ` +
            `${(upliftRate * 100).toFixed(0)}%. The user did not choose that number.`,
        );
      }
    }
  }
  const askUnits = offeredUnits + allocation.deltaCUnits + upliftUnits;

  // Equity is valued for the minimum test ONLY through a labelled conversion, or a
  // basis the normalizer already accepted. Never through an employer headline.
  const npv = evidence.equityNpvPerUnit;
  const counterEquityValue: Money | null = npv
    ? timesCount(npv, askUnits)
    : offer.equityValueState === "computed"
      ? offer.equityValue
      : null;
  const offerEquityValue: Money | null = npv
    ? timesCount(npv, offeredUnits)
    : offer.equityValueState === "computed"
      ? offer.equityValue
      : null;

  // --- Minimum feasibility -----------------------------------------------------
  //
  // TWO separate questions, deliberately not conflated:
  //   * does an EVIDENCE-SUPPORTED counter reach the minimum?  -> drives the failure
  //   * does the counter we actually make reach it?            -> drives the walk gate
  // A user who authorized a stretch has a path even where comparables do not
  // support one. They should be told both facts, not just the discouraging one.
  let offerBelowMinimum = false;

  const minimumOneTime = prefs.minimumOneTime;
  if (minimumOneTime) {
    if (cmp(offer.oneTimeCash, minimumOneTime) < 0) offerBelowMinimum = true;
    if (cmp(askOneTime, minimumOneTime) < 0) {
      failures.push("no_evidence_supported_counter_reaches_minimum");
      constraints.push(CONSTRAINT.ONE_TIME_MINIMUM_UNREACHED);
      uncertainties.push(
        `No one-time cash ask the evidence supports reaches the stated minimum of ${formatUSD(minimumOneTime)}.`,
      );
      if (prefs.authorizeStretch) {
        askOneTime = minimumOneTime;
        stretchAnchor = true;
        constraints.push(CONSTRAINT.ONE_TIME_MINIMUM_RAISED);
      }
    }
  }

  if (M) {
    calculationIds.push(CALC.MINIMUM_CHECK);
    constraints.push(prefs.allowSubstitution ? CONSTRAINT.SUBSTITUTION_ALLOWED : CONSTRAINT.SUBSTITUTION_DISALLOWED);

    const offerQualifying = recurringEquivalent({
      recurring: offer.recurringCash,
      oneTime: offer.oneTimeCash,
      equityValue: offerEquityValue,
      allowSubstitution: prefs.allowSubstitution,
      bridgeYears,
    });
    if (cmp(offerQualifying, M) < 0) offerBelowMinimum = true;

    // A counter is only EVIDENCE-SUPPORTED up to the evidence ceiling. Stretch is by
    // definition beyond it, so it is stripped before certifying the minimum.
    const hasAnyEvidence =
      allocation.supportedRecurring !== null || allocation.supportedOneTime !== null || npv !== null;
    const evidenceSupportedRecurring = sub(askRecurring, allocation.stretchApplied);
    const evidenceSupportedQualifying = recurringEquivalent({
      recurring: evidenceSupportedRecurring,
      oneTime: add(offer.oneTimeCash, allocation.deltaB),
      equityValue: counterEquityValue,
      allowSubstitution: prefs.allowSubstitution,
      bridgeYears,
    });
    const recurringMinimumReached = hasAnyEvidence && cmp(evidenceSupportedQualifying, M) >= 0;
    if (!recurringMinimumReached) {
      failures.push("no_evidence_supported_counter_reaches_minimum");
      constraints.push(CONSTRAINT.MINIMUM_UNREACHABLE);
      uncertainties.push(
        `No counter this evidence supports reaches the stated minimum of ${formatUSD(M)}. ` +
          "The ask is reported at the level the evidence supports; it has NOT been quietly raised to the minimum.",
      );
    }

    // Never silently clamp an ask below M. If the ask genuinely lands under the
    // minimum and stretch is authorized, raise it and say so in the open.
    const actualQualifying = recurringEquivalent({
      recurring: askRecurring,
      oneTime: askOneTime,
      equityValue: counterEquityValue,
      allowSubstitution: prefs.allowSubstitution,
      bridgeYears,
    });
    if (cmp(actualQualifying, M) < 0 && prefs.authorizeStretch) {
      const shortfall = sub(M, actualQualifying);
      askRecurring = add(askRecurring, shortfall);
      stretchAnchor = true;
      constraints.push(CONSTRAINT.MINIMUM_RAISED_ASK);
      uncertainties.push(
        `The ask was raised by ${formatUSD(shortfall)} to reach the stated minimum. That increment is above ` +
          "what market evidence supports and must be argued on grounds other than comparables.",
      );
    }
  }

  // Whether the counter we are actually going to make clears the stated floors,
  // computed AFTER every authorized raise. This is the walk gate.
  let counterReachesMinimum = true;
  if (minimumOneTime && cmp(askOneTime, minimumOneTime) < 0) counterReachesMinimum = false;
  if (M) {
    const finalQualifying = recurringEquivalent({
      recurring: askRecurring,
      oneTime: askOneTime,
      equityValue: counterEquityValue,
      allowSubstitution: prefs.allowSubstitution,
      bridgeYears,
    });
    if (cmp(finalQualifying, M) < 0) counterReachesMinimum = false;
  }

  // --- Push the recurring ask back down into a requestable base ----------------
  let requestedBaseSalary = pushRecurringToBase(askRecurring, allocation.mechanics);
  if (cmp(requestedBaseSalary, offer.baseSalary) < 0) {
    // A rounding step or an odd mechanics override must never produce a request
    // to lower the candidate's own base salary.
    requestedBaseSalary = offer.baseSalary;
    constraints.push(CONSTRAINT.BASE_FLOOR);
  }

  // --- Component requests, each tagged with the UNIT it is denominated in ------
  const componentRequests: ComponentRequest[] = [];
  const deltaOneTime = sub(askOneTime, offer.oneTimeCash);
  const deltaRecurring = sub(askRecurring, offer.recurringCash);

  if (deltaRecurring.micros > 0n) {
    componentRequests.push({
      axis: "A_recurring_cash",
      unit: "recurring_cash",
      label: "Total expected recurring cash",
      delta: deltaRecurring,
      absoluteAsk: askRecurring,
      rationale:
        allocation.mode === "upside"
          ? "Upside request anchored on a stated target or market evidence. The offer already meets the target, " +
            "so no gap-recovery formula was applied."
          : `Opening improvement of ${formatUSD(allocation.openingImprovement)} = gap of ${formatUSD(allocation.targetGap)} ` +
            `divided by lambda ${allocation.lambda}; ${formatUSD(allocation.deltaA)} of it is carried on recurring cash.`,
      calculationId: CALC.DELTA_A,
    });
    // The SAME movement expressed as base salary — a different number, and the one
    // a recruiter can actually put in a requisition. Tagged so nothing confuses them.
    componentRequests.push({
      axis: "A_recurring_cash",
      unit: "base_salary",
      label: "Base salary",
      delta: sub(requestedBaseSalary, offer.baseSalary),
      absoluteAsk: requestedBaseSalary,
      rationale:
        `${formatUSD(askRecurring)} of expected recurring cash, less fixed recurring pay and divided by ` +
        `1 + ${(allocation.mechanics.bonusPct * 100).toFixed(0)}% x ` +
        `${(allocation.mechanics.attainmentPrior * 100).toFixed(0)}% under the NEW employer's bonus plan.`,
      calculationId: CALC.REQUESTED_BASE,
    });
  }

  if (deltaOneTime.micros > 0n) {
    componentRequests.push({
      axis: "B_one_time_cash",
      unit: "one_time_cash",
      label: "One-time cash",
      delta: deltaOneTime,
      absoluteAsk: askOneTime,
      rationale:
        `Bridges ${formatUSD(allocation.deltaBRecurringEquivalent)} per year of recurring shortfall over ` +
        `${bridgeYears} year(s). The ask is the full ${formatUSD(askOneTime)}, which includes the ` +
        `${formatUSD(offer.oneTimeCash)} already offered.`,
      calculationId: CALC.DELTA_B,
    });
  }

  if (askUnits > offeredUnits && npv) {
    // Denominated in UNITS — the count is in the label, because units are what a
    // grant letter contains. The Money fields carry the labelled NPV conversion.
    componentRequests.push({
      axis: "C_equity",
      unit: "equity_units",
      label: `Equity: ${askUnits.toLocaleString("en-US")} units total`,
      delta: timesCount(npv, askUnits - offeredUnits),
      absoluteAsk: timesCount(npv, askUnits),
      rationale:
        `${(askUnits - offeredUnits).toLocaleString("en-US")} additional units ` +
        `(${allocation.deltaCUnits.toLocaleString("en-US")} to close the cash gap, ` +
        `${upliftUnits.toLocaleString("en-US")} from the ${prefs.riskPosture} equity uplift), ` +
        `converted at the labelled risk-adjusted NPV of ${formatUSD(npv)} per unit.`,
      calculationId: CALC.DELTA_C,
    });
  }

  const hasAsk = componentRequests.length > 0;
  const { verdict, rule } = pickVerdict({
    inputs,
    offerBelowMinimum,
    counterReachesMinimum,
    hasAsk,
    stretchAnchor,
    fullyPriced: completeness.isFullyPriced,
    constraints,
  });

  if (allocation.supportedRecurring === null) {
    uncertainties.push(
      "No recurring-cash market evidence was supplied, so the recurring ask is not bounded by comparables.",
    );
  }
  if (allocation.unallocatedResidual.micros > 0n) {
    uncertainties.push(
      `${formatUSD(allocation.unallocatedResidual)} per year of the opening improvement could not be placed on any ` +
        "axis the evidence supports.",
    );
  }

  const evidenceIds = uniqueSorted([
    ...(evidence.baseSalary?.sourceKeys ?? []),
    ...(evidence.oneTimeCash?.sourceKeys ?? []),
  ]);

  return {
    policyVersion: POLICY_VERSION,
    verdict,
    verdictRule: rule,
    selectedPolicy: prefs.riskPosture,
    lambda: allocation.lambda,
    openingAnchorRecurring: askRecurring,
    requestedBaseSalary,
    componentRequests,
    askLadder: buildAskLadder({
      offer,
      prefs,
      allocation,
      askRecurring,
      askOneTime,
      askUnits,
      upliftUnits,
      minimumBinds: offerBelowMinimum,
      unpricedComponentKinds: completeness.unknownComponentKinds,
      equityUpliftIsDefault: prefs.equityUpliftByPolicy === null,
    }),
    constraintsApplied: uniqueSorted(constraints),
    stretchAnchor,
    failures: uniqueSorted(failures) as readonly StrategyFailure[],
    // Two scores, deliberately never merged: one describes the DATA, one describes the CHOICE.
    evidenceConfidence: evidenceConfidenceOf(evidence),
    policyAggressiveness: policyAggressivenessOf(prefs, stretchAnchor),
    uncertainties,
    calculationIds: uniqueSorted(calculationIds),
    evidenceIds,
    // The band the ask was reasoned against, carried so the brief can show its work.
    // Source keys are canonicalized: the decision must not leak the order in which
    // the caller happened to list its evidence.
    evidenceInterval: evidence.baseSalary
      ? { ...evidence.baseSalary, sourceKeys: uniqueSorted(evidence.baseSalary.sourceKeys) }
      : null,
  };
}
