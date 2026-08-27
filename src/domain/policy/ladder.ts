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

function priorityRank(axis: Axis | null, priority: readonly Axis[]): number {
  // A null axis is a genuinely non-monetary ask ("get the bonus terms in
  // writing"). It sorts after every monetary axis rather than being forced
  // onto one it doesn't belong to.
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
  minimumBinds: boolean;
  unpricedComponentKinds?: readonly string[];
}): readonly AskLadderItem[] {
  const { offer, prefs, allocation, askRecurring, askOneTime, askUnits, minimumBinds } = args;
  const unpriced = args.unpricedComponentKinds ?? [];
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

  if (allocation.deltaB.micros > 0n) {
    items.push({
      tier: minimumBinds && allocation.deltaBRecurringEquivalent.micros > 0n ? "must_have" : "should_have",
      axis: "B_one_time_cash",
      label: "One-time cash",
      detail:
        `Ask for ${formatUSD(askOneTime)} in one-time cash, bridging ${formatUSD(allocation.deltaBRecurringEquivalent)} ` +
        `per year over ${prefs.bridgeYears} year(s).`,
    });
  }

  if (allocation.deltaCUnits > 0) {
    items.push({
      tier: "nice_to_have",
      axis: "C_equity",
      label: "Equity units",
      detail:
        `Ask for ${askUnits.toLocaleString("en-US")} units in total ` +
        `(${allocation.deltaCUnits.toLocaleString("en-US")} more), priced off the labelled NPV conversion.`,
    });
  }

  if (unpriced.length > 0) {
    items.push({
      tier: "must_have",
      axis: unpriced.includes("target_bonus") || unpriced.includes("fixed_recurring_cash")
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
