import type { Money } from "@/contracts/money";
import { LAMBDA, type UserPreferences } from "@/contracts/policy";
import { ZERO, add, atLeastZero, cmp, divideBy, min, scale, sub, toUnits } from "@/domain/money/money";
import { timesCount } from "@/domain/quantity/count";
import { CONSTRAINT } from "./constraints";
import {
  type EmployerMechanics,
  type EvidenceCeilings,
  type PolicyInputs,
  liftBaseToRecurring,
  newEmployerMechanics,
  percentileOf,
} from "./inputs";

export type AllocationMode = "target_recovery" | "upside" | "none";

export interface Allocation {
  readonly mode: AllocationMode;
  readonly lambda: number;
  readonly mechanics: EmployerMechanics;
  readonly targetGap: Money;
  /** target_gap / lambda. The number the allocations must sum to. */
  readonly openingImprovement: Money;
  readonly supportedRecurring: Money | null;
  readonly supportedOneTime: Money | null;
  readonly deltaA: Money;
  readonly deltaB: Money;
  readonly deltaCUnits: number;
  readonly deltaCPool: Money;
  /** deltaB expressed back in the recurring domain, for the sum invariant. */
  readonly deltaBRecurringEquivalent: Money;
  readonly deltaCRecurringEquivalent: Money;
  readonly unallocatedResidual: Money;
  readonly stretchApplied: Money;
  readonly constraints: readonly string[];
}

/** The evidence ceiling for recurring cash, ALREADY lifted out of the base domain. */
export function supportedRecurringCeiling(
  evidence: EvidenceCeilings,
  mechanics: EmployerMechanics,
): Money | null {
  if (!evidence.baseSalary) return null;
  const ceilingBase = percentileOf(evidence.baseSalary, evidence.ceilingPercentile ?? "p75");
  return liftBaseToRecurring(ceilingBase, mechanics);
}

export function supportedOneTimeCeiling(evidence: EvidenceCeilings): Money | null {
  if (!evidence.oneTimeCash) return null;
  return percentileOf(evidence.oneTimeCash, evidence.ceilingPercentile ?? "p75");
}

function validateBridgeYears(prefs: UserPreferences): number {
  const by = prefs.bridgeYears;
  if (!Number.isFinite(by) || by <= 0) {
    throw new RangeError("bridgeYears must be a finite number greater than zero");
  }
  return by;
}

/**
 * The allocation, exactly as specified.
 *
 *   1. target_gap          = max(T_A - O_A, 0)          (never negative -> never a pay cut)
 *      opening_improvement = target_gap / lambda
 *   2. delta_A   = min(opening_improvement, supported_A - O_A)
 *   3. delta_B   = min(residual x bridge_years, supported_B - O_B)
 *   4. delta_C   = only against a labelled NPV conversion
 *   5. residual  -> stretch if authorized, else it is reported unallocated
 *
 * Residual bookkeeping is done by subtraction in the recurring domain so that
 * deltaA + deltaB/bridge + deltaC/bridge + residual == opening_improvement exactly.
 * Recomputing the B leg by dividing back would drift by rounding and quietly
 * break the one invariant that proves no value evaporated.
 */
export function allocate(inputs: PolicyInputs): Allocation {
  const { offer, prefs, evidence } = inputs;
  const bridgeYears = validateBridgeYears(prefs);
  const mechanics = newEmployerMechanics(inputs);
  const lambda = LAMBDA[prefs.riskPosture];
  const constraints: string[] = [];

  const supportedRecurring = supportedRecurringCeiling(evidence, mechanics);
  const supportedOneTime = supportedOneTimeCeiling(evidence);

  const target = prefs.targetRecurring;
  const targetGap = target ? atLeastZero(sub(target, offer.recurringCash)) : ZERO;

  if (targetGap.micros === 0n) {
    return upsideAllocation(inputs, { lambda, mechanics, supportedRecurring, supportedOneTime, constraints });
  }

  // Step 1.
  const openingImprovement = divideBy(targetGap, lambda);
  let residual = openingImprovement;

  // Step 2 — A axis.
  let deltaA: Money;
  if (supportedRecurring === null) {
    // Nothing to cap against. The ask is not evidence-bounded and we say so
    // rather than inventing a ceiling or silently zeroing the headroom.
    constraints.push(CONSTRAINT.RECURRING_CEILING_ABSENT);
    deltaA = openingImprovement;
  } else {
    const headroomA = atLeastZero(sub(supportedRecurring, offer.recurringCash));
    deltaA = min(openingImprovement, headroomA);
    if (cmp(deltaA, openingImprovement) < 0) constraints.push(CONSTRAINT.RECURRING_CEILING);
  }
  residual = sub(residual, deltaA);

  // Step 3 — B axis. A recurring shortfall is bridged with a one-time pool sized
  // at bridge_years of that shortfall, then converted back for the residual math.
  let deltaB = ZERO;
  let deltaBRecurringEquivalent = ZERO;
  if (residual.micros > 0n) {
    const wantB = scale(residual, bridgeYears);
    if (supportedOneTime === null) {
      constraints.push(CONSTRAINT.ONE_TIME_EVIDENCE_ABSENT);
    } else {
      const headroomB = atLeastZero(sub(supportedOneTime, offer.oneTimeCash));
      deltaB = min(wantB, headroomB);
      if (cmp(deltaB, wantB) === 0) {
        // Took the whole ask: the recurring equivalent is exactly the residual.
        deltaBRecurringEquivalent = residual;
      } else {
        constraints.push(CONSTRAINT.ONE_TIME_CEILING);
        deltaBRecurringEquivalent = min(divideBy(deltaB, bridgeYears), residual);
      }
      residual = sub(residual, deltaBRecurringEquivalent);
    }
  }

  // Step 4 — C axis. Units only, and only against a labelled NPV conversion.
  let deltaCUnits = 0;
  let deltaCPool = ZERO;
  let deltaCRecurringEquivalent = ZERO;
  if (residual.micros > 0n) {
    const npv = evidence.equityNpvPerUnit;
    if (!npv || npv.micros <= 0n) {
      // No defensible units-to-dollars conversion exists, so equity cannot absorb
      // the gap. Manufacturing one would be the exact failure mode this product sells against.
      constraints.push(CONSTRAINT.EQUITY_CONVERSION_ABSENT);
    } else {
      const wantPool = scale(residual, bridgeYears);
      let units = Math.floor(toUnits(wantPool) / toUnits(npv));
      if (evidence.equityUnitsCeiling !== null) {
        const headroomUnits = Math.max(0, evidence.equityUnitsCeiling - (offer.equityUnits ?? 0));
        if (units > headroomUnits) {
          units = headroomUnits;
          constraints.push(CONSTRAINT.EQUITY_UNITS_CEILING);
        }
      }
      deltaCUnits = Math.max(0, units);
      deltaCPool = timesCount(npv, deltaCUnits);
      deltaCRecurringEquivalent = min(divideBy(deltaCPool, bridgeYears), residual);
      residual = sub(residual, deltaCRecurringEquivalent);
    }
  }

  // Step 5 — whatever is left.
  let stretchApplied = ZERO;
  if (residual.micros > 0n) {
    if (prefs.authorizeStretch) {
      stretchApplied = residual;
      deltaA = add(deltaA, residual);
      constraints.push(CONSTRAINT.STRETCH_AUTHORIZED);
      residual = ZERO;
    } else {
      constraints.push(CONSTRAINT.STRETCH_NOT_AUTHORIZED);
    }
  }

  return {
    mode: "target_recovery",
    lambda,
    mechanics,
    targetGap,
    openingImprovement,
    supportedRecurring,
    supportedOneTime,
    deltaA,
    deltaB,
    deltaCUnits,
    deltaCPool,
    deltaBRecurringEquivalent,
    deltaCRecurringEquivalent,
    unallocatedResidual: residual,
    stretchApplied,
    constraints,
  };
}

/**
 * Zero or negative gap: the offer already meets or beats the target.
 *
 * There is no target to recover, so there is no lambda anchor — running the
 * lambda formula on a clamped-to-zero gap would produce an ask of zero and
 * running it on the true negative gap would recommend a PAY CUT. Neither is an
 * answer. If the user still wants to negotiate, the ask comes from a separate
 * upside number they stated, or from an evidence anchor. Never from lambda.
 */
function upsideAllocation(
  inputs: PolicyInputs,
  ctx: {
    lambda: number;
    mechanics: EmployerMechanics;
    supportedRecurring: Money | null;
    supportedOneTime: Money | null;
    constraints: string[];
  },
): Allocation {
  const { offer, prefs, upside } = inputs;
  const constraints = ctx.constraints;
  constraints.push(CONSTRAINT.NO_TARGET_GAP);

  let deltaA = ZERO;
  let mode: AllocationMode = "none";

  if (upside?.requested) {
    const userAnchor = upside.userStatedTargetRecurring ?? null;
    if (userAnchor) {
      deltaA = atLeastZero(sub(userAnchor, offer.recurringCash));
      constraints.push(CONSTRAINT.UPSIDE_FROM_USER);
      mode = "upside";
    } else if (ctx.supportedRecurring) {
      deltaA = atLeastZero(sub(ctx.supportedRecurring, offer.recurringCash));
      constraints.push(CONSTRAINT.UPSIDE_FROM_EVIDENCE);
      mode = "upside";
    } else {
      constraints.push(CONSTRAINT.UPSIDE_UNAVAILABLE);
    }
  }

  return {
    mode,
    lambda: ctx.lambda,
    mechanics: ctx.mechanics,
    targetGap: ZERO,
    openingImprovement: ZERO,
    supportedRecurring: ctx.supportedRecurring,
    supportedOneTime: ctx.supportedOneTime,
    deltaA,
    deltaB: ZERO,
    deltaCUnits: 0,
    deltaCPool: ZERO,
    deltaBRecurringEquivalent: ZERO,
    deltaCRecurringEquivalent: ZERO,
    unallocatedResidual: ZERO,
    stretchApplied: ZERO,
    constraints,
  };
}

/** Sum of every allocation leg, expressed in the recurring domain. */
export function allocatedRecurringTotal(a: Allocation): Money {
  return add(add(a.deltaA, a.deltaBRecurringEquivalent), add(a.deltaCRecurringEquivalent, a.unallocatedResidual));
}
