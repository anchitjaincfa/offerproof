import type { Money } from "@/contracts/money";
import type {
  ComponentRequest,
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


/**
 * The NAMED rule behind a verdict.
 *
 * A verdict the product cannot name is a verdict it cannot defend — and `walk`
 * in particular is only permitted under a named rule. Carrying the rule on the
 * decision keeps the customer brief and the operator console from disagreeing.
 */
function verdictRuleFor(args: {
  verdict: Verdict;
  offerBelowMinimum: boolean;
  counterReachesMinimum: boolean;
  stretchAnchor: boolean;
  failures: readonly StrategyFailure[];
}): VerdictRule {
  const { verdict, offerBelowMinimum, counterReachesMinimum, stretchAnchor, failures } = args;

  if (verdict === "walk") {
    return {
      id: "R-01",
      name: "offer_below_stated_minimum_no_feasible_path",
      explanation:
        "The offer is below the minimum you stated, and no counter the evidence supports reaches it. " +
        "The walk-away line is yours; this rule only holds you to it.",
    };
  }
  if (verdict === "accept") {
    return {
      id: "R-05",
      name: "offer_at_or_above_target",
      explanation:
        "The offer already meets or exceeds the target you set, so no gap-recovery ask applies.",
    };
  }
  if (offerBelowMinimum && counterReachesMinimum) {
    return {
      id: "R-03",
      name: "offer_below_stated_minimum_feasible_path",
      explanation:
        "The offer is below your stated minimum, but an evidence-supported counter reaches it. " +
        "That is why this is a hard counter rather than a walk.",
    };
  }
  if (stretchAnchor) {
    return {
      id: "R-04",
      name: "stretch_anchor_authorised",
      explanation:
        "The opening ask exceeds the ceiling the evidence supports. You authorised a stretch anchor, " +
        "so it is presented as one and labelled accordingly.",
    };
  }
  if (failures.includes("unallocated_opening_gap")) {
    return {
      id: "R-06",
      name: "opening_gap_not_fully_allocable",
      explanation:
        "Part of the opening improvement could not be placed on any axis the evidence supports, " +
        "so the ask is smaller than the target gap implies.",
    };
  }
  return {
    id: "R-02",
    name: "within_band_counter",
    explanation:
      "The offer sits inside the supported band and a counter is available without exceeding it.",
  };
}

function pickVerdict(args: {
  inputs: PolicyInputs;
  offerBelowMinimum: boolean;
  counterReachesMinimum: boolean;
  hasAsk: boolean;
  stretchAnchor: boolean;
  fullyPriced: boolean;
  constraints: string[];
}): Verdict {
  const { inputs, offerBelowMinimum, counterReachesMinimum, hasAsk, stretchAnchor, constraints } = args;

  // "walk" is only ever reachable through a NAMED rule. There is no vibes path to it.
  if (inputs.walkOverride) {
    constraints.push(CONSTRAINT.WALK_OVERRIDE);
    return "walk";
  }
  const disqualifiers = inputs.hardDisqualifiers ?? [];
  if (disqualifiers.length > 0) {
    for (const d of [...disqualifiers].sort((a, b) => a.key.localeCompare(b.key))) {
      constraints.push(`${CONSTRAINT.WALK_DISQUALIFIER}:${d.key}`);
    }
    return "walk";
  }
  if (offerBelowMinimum && !counterReachesMinimum) {
    constraints.push(CONSTRAINT.WALK_BELOW_MINIMUM);
    return "walk";
  }
  if (offerBelowMinimum || stretchAnchor) return "counter_hard";
  if (hasAsk) return "counter";
  if (inputs.offer.equityValueState === "equity_value_unknown") return "counter";
  // An offer with an unpriced component cannot be accepted, because nobody yet
  // knows what is being accepted. The counter is a request for the number.
  if (!args.fullyPriced) return "counter";
  return "accept";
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
  const askOneTime = add(offer.oneTimeCash, allocation.deltaB);
  const offeredUnits = offer.equityUnits ?? 0;
  const askUnits = offeredUnits + allocation.deltaCUnits;
  let stretchAnchor = allocation.stretchApplied.micros > 0n;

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
  let counterReachesMinimum = true;
  let offerBelowMinimum = false;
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
    offerBelowMinimum = cmp(offerQualifying, M) < 0;

    // A counter is only EVIDENCE-SUPPORTED up to the evidence ceiling. Stretch is by
    // definition beyond it, so it is stripped before certifying the minimum.
    const hasAnyEvidence =
      allocation.supportedRecurring !== null || allocation.supportedOneTime !== null || npv !== null;
    const evidenceSupportedRecurring = sub(askRecurring, allocation.stretchApplied);
    const evidenceSupportedQualifying = recurringEquivalent({
      recurring: evidenceSupportedRecurring,
      oneTime: askOneTime,
      equityValue: counterEquityValue,
      allowSubstitution: prefs.allowSubstitution,
      bridgeYears,
    });
    counterReachesMinimum = hasAnyEvidence && cmp(evidenceSupportedQualifying, M) >= 0;

    if (!counterReachesMinimum) {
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

  // --- Push the recurring ask back down into a requestable base ----------------
  let requestedBaseSalary = pushRecurringToBase(askRecurring, allocation.mechanics);
  if (cmp(requestedBaseSalary, offer.baseSalary) < 0) {
    // A rounding step or an odd mechanics override must never produce a request
    // to lower the candidate's own base salary.
    requestedBaseSalary = offer.baseSalary;
    constraints.push(CONSTRAINT.BASE_FLOOR);
  }

  // --- Component requests ------------------------------------------------------
  const componentRequests: ComponentRequest[] = [];
  if (allocation.deltaA.micros > 0n) {
    componentRequests.push({
      axis: "A_recurring_cash",
      unit: "recurring_cash",
      label: "Total expected recurring cash",
      delta: allocation.deltaA,
      absoluteAsk: askRecurring,
      rationale:
        allocation.mode === "upside"
          ? "Upside request anchored on a stated target or market evidence. The offer already meets the target, " +
            "so no gap-recovery formula was applied."
          : `Opening improvement of ${formatUSD(allocation.openingImprovement)} = gap of ${formatUSD(allocation.targetGap)} ` +
            `divided by lambda ${allocation.lambda}; ${formatUSD(allocation.deltaA)} of it is carried on recurring cash. ` +
            `Requested as a base salary of ${formatUSD(requestedBaseSalary)} under the new employer's bonus mechanics.`,
      calculationId: CALC.DELTA_A,
    });
  }
  if (allocation.deltaB.micros > 0n) {
    componentRequests.push({
      axis: "B_one_time_cash",
      unit: "one_time_cash",
      label: "One-time cash",
      delta: allocation.deltaB,
      absoluteAsk: askOneTime,
      rationale:
        `Bridges ${formatUSD(allocation.deltaBRecurringEquivalent)} per year of recurring shortfall over ` +
        `${bridgeYears} year(s). The ask is the full ${formatUSD(askOneTime)}, which includes the ` +
        `${formatUSD(offer.oneTimeCash)} already offered.`,
      calculationId: CALC.DELTA_B,
    });
  }
  if (allocation.deltaCUnits > 0 && npv) {
    componentRequests.push({
      axis: "C_equity",
      unit: "equity_units",
      label: `Equity units (${askUnits.toLocaleString("en-US")} total)`,
      delta: allocation.deltaCPool,
      absoluteAsk: timesCount(npv, askUnits),
      rationale:
        `${allocation.deltaCUnits.toLocaleString("en-US")} additional units, converted at the labelled risk-adjusted ` +
        `NPV of ${formatUSD(npv)} per unit. Stated in units, because units are what a grant letter contains.`,
      calculationId: CALC.DELTA_C,
    });
  }

  const hasAsk = componentRequests.length > 0;
  const verdict = pickVerdict({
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

  const resolvedFailures = uniqueSorted(failures) as readonly StrategyFailure[];

  return {
    policyVersion: POLICY_VERSION,
    verdict,
    verdictRule: verdictRuleFor({
      verdict,
      offerBelowMinimum,
      counterReachesMinimum,
      stretchAnchor,
      failures: resolvedFailures,
    }),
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
      minimumBinds: offerBelowMinimum,
      unpricedComponentKinds: completeness.unknownComponentKinds,
    }),
    constraintsApplied: uniqueSorted(constraints),
    stretchAnchor,
    failures: resolvedFailures,
    // Two scores, deliberately never merged: one describes the DATA, one describes the CHOICE.
    evidenceConfidence: evidenceConfidenceOf(evidence),
    policyAggressiveness: policyAggressivenessOf(prefs, stretchAnchor),
    uncertainties,
    calculationIds: uniqueSorted(calculationIds),
    evidenceIds,
    // The band the ask was reasoned against, carried so the brief can show its work.
    // sourceKeys are canonicalised: carrying them in arrival order would make the
    // caller's iteration order observable in the decision, which the
    // "input ordering is never load-bearing" invariant correctly forbids.
    evidenceInterval: evidence.baseSalary
      ? { ...evidence.baseSalary, sourceKeys: uniqueSorted(evidence.baseSalary.sourceKeys) }
      : null,
  };
}
