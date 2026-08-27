import type { Axis, Money } from "@/contracts/money";
import type { AskLadderItem, NormalizedOffer, UserPreferences } from "@/contracts/policy";
import { formatUSD } from "@/domain/money/money";
import type { Allocation } from "./allocation";

const TIER_RANK: Readonly<Record<AskLadderItem["tier"], number>> = {
  must_have: 0,
  should_have: 1,
  nice_to_have: 2,
};

const AXIS_FALLBACK_RANK: Readonly<Record<Axis, number>> = {
  A_recurring_cash: 0,
  B_one_time_cash: 1,
  C_equity: 2,
};

/** Non-monetary items sort last within a tier: they have no axis to rank by. */
function priorityRank(axis: Axis | null, priority: readonly Axis[]): number {
  if (axis === null) return priority.length + 100;
  const i = priority.indexOf(axis);
  return i === -1 ? AXIS_FALLBACK_RANK[axis] + priority.length : i;
}

/**
 * The ladder is what the candidate actually says, ordered by what they cannot give up.
 *
 * Tiering is driven by the MINIMUM, not by preference: anything required to clear M
 * is must_have. `componentPriority` only orders items within a tier — a preference
 * cannot promote a nice-to-have above a walk-away condition.
 */
export function buildAskLadder(args: {
  offer: NormalizedOffer;
  prefs: UserPreferences;
  allocation: Allocation;
  askRecurring: Money;
  askOneTime: Money;
  askUnits: number;
  upliftUnits?: number;
  minimumBinds: boolean;
  unpricedComponentKinds?: readonly string[];
  equityUpliftIsDefault?: boolean;
}): readonly AskLadderItem[] {
  const { offer, prefs, allocation, askRecurring, askOneTime, askUnits, minimumBinds } = args;
  const unpriced = args.unpricedComponentKinds ?? [];
  const offeredUnits = offer.equityUnits ?? 0;
  const items: AskLadderItem[] = [];

  if (allocation.deltaA.micros > 0n) {
    items.push({
      tier: minimumBinds ? "must_have" : "should_have",
      axis: "A_recurring_cash",
      label: "Recurring cash",
      detail:
        `Move total expected recurring cash to ${formatUSD(askRecurring)} per year ` +
        `(up ${formatUSD(allocation.deltaA)} from ${formatUSD(offer.recurringCash)}).`,
    });
  }

  if (askOneTime.micros > offer.oneTimeCash.micros) {
    items.push({
      tier: minimumBinds && allocation.deltaBRecurringEquivalent.micros > 0n ? "must_have" : "should_have",
      axis: "B_one_time_cash",
      label: "One-time cash",
      detail:
        `Ask for ${formatUSD(askOneTime)} in one-time cash, bridging ` +
        `${formatUSD(allocation.deltaBRecurringEquivalent)} per year over ${prefs.bridgeYears} year(s).`,
    });
  }

  if (askUnits > offeredUnits) {
    items.push({
      tier: "nice_to_have",
      axis: "C_equity",
      label: "Equity units",
      detail:
        `Ask for ${askUnits.toLocaleString("en-US")} units in total ` +
        `(${(askUnits - offeredUnits).toLocaleString("en-US")} more).` +
        (args.equityUpliftIsDefault && (args.upliftUnits ?? 0) > 0
          ? ` Part of that is Offerproof's published ${prefs.riskPosture} equity uplift, not a number you chose.`
          : ""),
    });
  }

  if (unpriced.length > 0) {
    items.push({
      tier: "must_have",
      axis:
        unpriced.includes("target_bonus") || unpriced.includes("fixed_recurring_cash")
          ? "A_recurring_cash"
          : "B_one_time_cash",
      label: "Unpriced components",
      detail:
        `Ask for the stated value of: ${unpriced.join(", ")}. These are named in the offer without a number, ` +
        "so every total here treats them as zero, which they are not known to be.",
    });
  }

  // The single highest-value non-cash ask this product makes. A grant whose value
  // cannot be established is not a number you can negotiate against.
  if (offer.equityValueState === "equity_value_unknown") {
    items.push({
      tier: "must_have",
      axis: "C_equity",
      label: "Equity valuation basis",
      detail:
        "Request the current 409A price per share, the fully diluted share count, and the preferred price " +
        "used in any headline figure. Until those exist the grant has no defensible value.",
    });
  }

  // --- Genuinely non-monetary asks. These belong to no axis. -------------------
  if (offer.bonusPct > 0) {
    items.push({
      tier: "should_have",
      axis: null,
      label: "Bonus terms in writing",
      detail:
        `The offer prices a ${(offer.bonusPct * 100).toFixed(0)}% target bonus at a ` +
        `${(offer.attainmentPrior * 100).toFixed(0)}% attainment prior. Ask for the plan document, the payout ` +
        "history, and whether payment requires being employed on the payment date.",
    });
  }

  items.push({
    tier: "nice_to_have",
    axis: null,
    label: "Severance floor",
    detail:
      "Ask for a stated severance floor and for accelerated vesting on a termination without cause. " +
      "Neither costs the employer anything today, which is what makes them askable.",
  });

  if (allocation.unallocatedResidual.micros > 0n) {
    items.push({
      tier: "nice_to_have",
      axis: "A_recurring_cash",
      label: "Unbridged gap",
      detail:
        `${formatUSD(allocation.unallocatedResidual)} per year of the opening improvement has no evidence-supported ` +
        "home. Raise it as a level or scope conversation rather than as a number.",
    });
  }

  return [...items].sort((a, b) => {
    const t = TIER_RANK[a.tier] - TIER_RANK[b.tier];
    if (t !== 0) return t;
    const p = priorityRank(a.axis, prefs.componentPriority) - priorityRank(b.axis, prefs.componentPriority);
    if (p !== 0) return p;
    return a.label.localeCompare(b.label);
  });
}
