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
import { add, cmp, divideBy, formatUSD, max, min, sub } from "@/domain/money/money";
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
  /** Does the counter the EVIDENCE supports reach the floors? Drives the verdict wording. */
  evidenceReachesMinimum: boolean;
  /** True when ANY axis carrying a delta has no evidence bounding it. */
  askUnboundedByEvidence: boolean;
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
  if (offerBelowMinimum) {
    // Reaching the floor and reaching it ON THE EVIDENCE are different states.
    // R-03 asserts market support in so many words, so it may only be selected
    // when the evidence-supported counter — not merely the actual ask — gets
    // there. Otherwise the brief would record the failure and then contradict it.
    return args.evidenceReachesMinimum
      ? { verdict: "counter_hard", rule: VERDICT_RULES.BELOW_MINIMUM_FEASIBLE }
      : { verdict: "counter_hard", rule: VERDICT_RULES.BELOW_MINIMUM_NO_MARKET_SUPPORT };
  }
  if (stretchAnchor) return { verdict: "counter_hard", rule: VERDICT_RULES.STRETCH_BEYOND_EVIDENCE };
  if (hasAsk) {
    // An ask that no comparable bounds is not a "within band" ask, and the rule
    // that names it must not claim market evidence supports it. R-04 says exactly
    // that, so a preference-derived ask gets its own honest rule instead.
    return args.askUnboundedByEvidence
      ? { verdict: "counter", rule: VERDICT_RULES.PREFERENCE_DERIVED_COUNTER }
      : { verdict: "counter", rule: VERDICT_RULES.WITHIN_BAND_COUNTER };
  }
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
  let minimumFloorApplied = false;

  // The labelled units-to-dollars conversion, or nothing. A zero rate is not a
  // conversion, so it is normalized away here rather than at each use site.
  const rawNpv = evidence.equityNpvPerUnit;
  const npv: Money | null = rawNpv && rawNpv.micros > 0n ? rawNpv : null;

  // --- C axis: gap-driven units, floored by the published policy uplift --------
  // The uplift is NOT part of the gap allocation and deliberately sits outside the
  // sum invariant: it answers "what does this policy ask for on equity", not
  // "how is the recurring gap closed".
  //
  // It is computed ONLY when a labelled NPV exists, because a ComponentRequest is
  // emitted only then. An uplift that raised `askUnits` without emitting a request
  // put an equity increase in the ask ladder while the verdict said "accept" —
  // a brief that says accept while listing something to ask for is incoherent.
  // The ladder item and the request now stand or fall together.
  const upliftTable = prefs.equityUpliftByPolicy ?? DEFAULT_EQUITY_UPLIFT;
  const upliftRate = upliftTable[prefs.riskPosture];
  let upliftUnits = 0;
  if (npv !== null && offeredUnits > 0 && upliftRate > 0) {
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
  const counterEquityValue: Money | null =
    npv !== null
      ? timesCount(npv, askUnits)
      : offer.equityValueState === "computed"
        ? offer.equityValue
        : null;
  const offerEquityValue: Money | null =
    npv !== null
      ? timesCount(npv, offeredUnits)
      : offer.equityValueState === "computed"
        ? offer.equityValue
        : null;

  // An NPV per unit establishes a CONVERSION RATE. It is not evidence that the
  // employer will grant more units, and treating it as such lets arbitrary
  // residual become units and then certify a minimum as evidence-supported. Only
  // a stated unit ceiling bounds the C axis; without one the equity ask is
  // preference-derived and certifies nothing.
  const equityUnitsCeiling = evidence.equityUnitsCeiling;
  const equityAskIsEvidenceBounded = npv !== null && equityUnitsCeiling !== null;
  const supportedEquityValue: Money | null =
    npv !== null && equityUnitsCeiling !== null
      ? timesCount(npv, Math.max(offeredUnits, Math.min(askUnits, equityUnitsCeiling)))
      : offerEquityValue;
  if (askUnits > offeredUnits && !equityAskIsEvidenceBounded) {
    constraints.push(CONSTRAINT.EQUITY_CEILING_ABSENT);
    uncertainties.push(
      "No employer equity-unit ceiling was supplied. The NPV per unit converts units into dollars; it is not " +
        "evidence that more units are available, so the equity ask is derived from policy rather than from " +
        "market data and does not count toward any minimum.",
    );
  }

  // --- Minimum feasibility -----------------------------------------------------
  //
  // TWO separate questions, deliberately not conflated:
  //   * does an EVIDENCE-SUPPORTED counter reach the minimum?  -> the failure, AND
  //     the verdict rule, because only that rule may assert market support
  //   * does the counter we actually make reach it?            -> the walk gate only
  // A user who authorized a stretch has a path even where comparables do not
  // support one. They should be told both facts, not just the discouraging one —
  // and the two facts must never be reported using each other's words.
  let offerBelowMinimum = false;

  // The counter RESTRICTED to what each axis's OWN evidence bounds. Read as
  // functions rather than constants because the floors below still move the asks,
  // and every reader of these numbers must see the post-floor state.
  //
  // Certified PER AXIS, never by a global "some evidence exists" flag: a one-time
  // interval says nothing about recurring headroom, and an NPV per unit is a
  // conversion rate rather than employer headroom. A leg with no evidence of its
  // own contributes just what the offer already puts on the table, which is money
  // in hand rather than a claim about the market.
  const supportedRecurringAsk = (): Money =>
    allocation.supportedRecurring === null
      ? offer.recurringCash
      : max(offer.recurringCash, min(askRecurring, allocation.supportedRecurring));
  const supportedOneTimeAsk = (): Money =>
    allocation.supportedOneTime === null
      ? offer.oneTimeCash
      : max(offer.oneTimeCash, min(askOneTime, allocation.supportedOneTime));
  const evidenceSupportedQualifying = (): Money =>
    recurringEquivalent({
      recurring: supportedRecurringAsk(),
      oneTime: supportedOneTimeAsk(),
      equityValue: supportedEquityValue,
      allowSubstitution: prefs.allowSubstitution,
      bridgeYears,
    });

  const minimumOneTime = prefs.minimumOneTime;
  if (minimumOneTime) {
    if (cmp(offer.oneTimeCash, minimumOneTime) < 0) offerBelowMinimum = true;

    // A one-time minimum seeds its own floor on the B axis, bounded by the B-axis
    // evidence ceiling. It does NOT wait for a recurring residual to happen to
    // spill into one-time cash: supported one-time headroom the user has stated a
    // floor against is askable on its own.
    const ceilingB = allocation.supportedOneTime;
    if (ceilingB !== null && cmp(askOneTime, minimumOneTime) < 0) {
      const floorB = min(minimumOneTime, ceilingB);
      if (cmp(floorB, askOneTime) > 0) {
        askOneTime = floorB;
        calculationIds.push(CALC.MINIMUM_FLOOR);
      }
      // At or below the ceiling the floor is EVIDENCE-SUPPORTED, so it is not a
      // stretch and `stretchAnchor` stays where it is.
      constraints.push(
        cmp(minimumOneTime, ceilingB) <= 0
          ? CONSTRAINT.ONE_TIME_MINIMUM_FLOOR_SUPPORTED
          : CONSTRAINT.ONE_TIME_MINIMUM_FLOOR_CEILING_BOUND,
      );
    }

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

    // --- The minimum seeds its own floor, independently of any target ---------
    //
    // A minimum is a floor on the A axis in its own right. Deriving the ask ONLY
    // from `max(T - offer, 0)` means a user who states a minimum and no target
    // gets no ask at all — and is then told to WALK from an offer the evidence
    // says they can counter. That is the worst output this product can produce.
    //
    // The floor is bounded by the A-axis evidence ceiling. At or below that
    // ceiling it is EVIDENCE-SUPPORTED, so it must not set `stretchAnchor`; only
    // the part above the ceiling is a stretch, and that is handled below.
    const ceilingA = allocation.supportedRecurring;
    const qualifyingBeforeFloor = recurringEquivalent({
      recurring: askRecurring,
      oneTime: askOneTime,
      equityValue: counterEquityValue,
      allowSubstitution: prefs.allowSubstitution,
      bridgeYears,
    });
    if (ceilingA !== null && cmp(qualifyingBeforeFloor, M) < 0) {
      // Only the RECURRING shortfall is sought here; whatever substitution already
      // contributes is not asked for twice.
      const wanted = add(askRecurring, sub(M, qualifyingBeforeFloor));
      const floor = min(wanted, ceilingA);
      if (cmp(floor, askRecurring) > 0) {
        askRecurring = floor;
        minimumFloorApplied = true;
        calculationIds.push(CALC.MINIMUM_FLOOR);
      }
      constraints.push(
        cmp(wanted, ceilingA) <= 0
          ? CONSTRAINT.MINIMUM_FLOOR_SUPPORTED
          : CONSTRAINT.MINIMUM_FLOOR_CEILING_BOUND,
      );
    }

    // --- Is there an EVIDENCE-SUPPORTED counter that reaches the minimum? -----
    const recurringMinimumReached = cmp(evidenceSupportedQualifying(), M) >= 0;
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

  // Two gates over the stated floors, computed AFTER every authorized raise.
  //
  //   counterReachesMinimum  — the counter we will ACTUALLY make. This and only
  //                            this is the walk gate: a user who authorized a
  //                            stretch has a path, and must not be told to walk.
  //   evidenceReachesMinimum — the counter the EVIDENCE supports. This and only
  //                            this may select a rule whose words assert that
  //                            market data backs the counter.
  let counterReachesMinimum = true;
  let evidenceReachesMinimum = true;
  if (minimumOneTime) {
    if (cmp(askOneTime, minimumOneTime) < 0) counterReachesMinimum = false;
    if (cmp(supportedOneTimeAsk(), minimumOneTime) < 0) evidenceReachesMinimum = false;
  }
  if (M) {
    const finalQualifying = recurringEquivalent({
      recurring: askRecurring,
      oneTime: askOneTime,
      equityValue: counterEquityValue,
      allowSubstitution: prefs.allowSubstitution,
      bridgeYears,
    });
    if (cmp(finalQualifying, M) < 0) counterReachesMinimum = false;
    if (cmp(evidenceSupportedQualifying(), M) < 0) evidenceReachesMinimum = false;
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
    const gapRationale =
      allocation.mode === "upside"
        ? "Upside request anchored on a stated target or market evidence. The offer already meets the target, " +
          "so no gap-recovery formula was applied."
        : allocation.targetGap.micros > 0n
          ? `Opening improvement of ${formatUSD(allocation.openingImprovement)} = gap of ${formatUSD(allocation.targetGap)} ` +
            `divided by lambda ${allocation.lambda}; ${formatUSD(allocation.deltaA)} of it is carried on recurring cash.`
          : "The offer meets or beats the stated target, so no gap-recovery formula was applied.";
    componentRequests.push({
      axis: "A_recurring_cash",
      unit: "recurring_cash",
      label: "Total expected recurring cash",
      delta: deltaRecurring,
      absoluteAsk: askRecurring,
      rationale: minimumFloorApplied
        ? `${gapRationale} Raised to ${formatUSD(askRecurring)} by the stated recurring minimum, held at or below ` +
          "the recurring evidence ceiling, so this floor is what the comparables support."
        : gapRationale,
      // The number's proximate origin, so the trace names the step that produced
      // it: a floor-raised ask did not come out of the lambda allocation alone.
      calculationId: minimumFloorApplied ? CALC.MINIMUM_FLOOR : CALC.DELTA_A,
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
    const tail =
      `The ask is the full ${formatUSD(askOneTime)}, which includes the ` +
      `${formatUSD(offer.oneTimeCash)} already offered.`;
    componentRequests.push({
      axis: "B_one_time_cash",
      unit: "one_time_cash",
      label: "One-time cash",
      delta: deltaOneTime,
      absoluteAsk: askOneTime,
      rationale:
        allocation.deltaBRecurringEquivalent.micros > 0n
          ? `Bridges ${formatUSD(allocation.deltaBRecurringEquivalent)} per year of recurring shortfall over ` +
            `${bridgeYears} year(s). ${tail}`
          : `Driven by the stated one-time minimum rather than by a recurring shortfall. ${tail}`,
      calculationId: CALC.DELTA_B,
    });
  }

  if (askUnits > offeredUnits && npv !== null) {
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
        `converted at the labelled risk-adjusted NPV of ${formatUSD(npv)} per unit.` +
        (equityAskIsEvidenceBounded
          ? ""
          : " No employer unit ceiling was supplied, so this count is policy-derived and not bounded by evidence."),
      calculationId: CALC.DELTA_C,
    });
  }

  const hasAsk = componentRequests.length > 0;

  // The evidence claim applies to the WHOLE ask, so the unbounded status is ORed
  // across every axis carrying a positive delta. Stopping at the highest-priority
  // axis let an evidence-bounded recurring leg vouch for an equity leg that no
  // unit ceiling bounds — R-04 would then claim comparables back all of it.
  const askUnboundedByEvidence =
    (deltaRecurring.micros > 0n && allocation.supportedRecurring === null) ||
    (deltaOneTime.micros > 0n && allocation.supportedOneTime === null) ||
    (askUnits > offeredUnits && !equityAskIsEvidenceBounded);

  const { verdict, rule } = pickVerdict({
    inputs,
    offerBelowMinimum,
    counterReachesMinimum,
    evidenceReachesMinimum,
    hasAsk,
    askUnboundedByEvidence,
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
