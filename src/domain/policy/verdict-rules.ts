import type { VerdictRule } from "@/contracts/policy";

/**
 * Every verdict this engine can reach, with a stable id.
 *
 * A verdict the product cannot name is a verdict it cannot defend. `walk` in
 * particular is reachable ONLY through one of the named walk rules below —
 * there is no path to it from a merely disappointing offer.
 */
export const VERDICT_RULES = {
  EXPLICIT_OVERRIDE: {
    id: "R-00",
    name: "explicit_user_override",
    explanation: "The user directed a walk explicitly. No analysis overrides a stated decision.",
  },
  BELOW_MINIMUM_NO_PATH: {
    id: "R-01",
    name: "offer_below_stated_minimum",
    explanation:
      "The offer is below the stated minimum and no counter the evidence supports reaches it. " +
      "There is no path from this offer to the floor the user set.",
  },
  HARD_DISQUALIFIER: {
    id: "R-02",
    name: "hard_disqualifier",
    explanation: "A term was flagged as a hard disqualifier, which ends the analysis regardless of the numbers.",
  },
  BELOW_MINIMUM_FEASIBLE: {
    id: "R-03",
    name: "offer_below_stated_minimum_feasible_path",
    explanation:
      "The offer is below the stated minimum, but an evidence-supported counter reaches it. " +
      "This is a hard counter, not a walk.",
  },
  WITHIN_BAND_COUNTER: {
    id: "R-04",
    name: "within_band_counter",
    explanation: "The offer clears the minimum and market evidence supports asking for more.",
  },
  ACCEPT_AT_OR_ABOVE_TARGET: {
    id: "R-05",
    name: "accept_at_or_above_target",
    explanation:
      "The offer meets or beats the target, is fully priced, and no supported ask remains. " +
      "There is nothing left to counter for.",
  },
  STRETCH_BEYOND_EVIDENCE: {
    id: "R-06",
    name: "stretch_anchor_beyond_evidence",
    explanation:
      "The user authorized a stretch, so the ask deliberately exceeds what comparables support. " +
      "It must be argued on grounds other than market data.",
  },
  UNPRICED_COMPONENTS: {
    id: "R-07",
    name: "unpriced_components_require_figures",
    explanation:
      "The offer names components it does not price. Nobody yet knows what is being accepted, " +
      "so the counter is a request for the numbers.",
  },
  EQUITY_BASIS_MISSING: {
    id: "R-08",
    name: "equity_value_unknown_requires_basis",
    explanation:
      "The grant has no defensible valuation basis, so the counter asks for the 409A and the " +
      "fully diluted share count before anything else.",
  },
  BELOW_MINIMUM_NO_MARKET_SUPPORT: {
    id: "R-10",
    name: "offer_below_stated_minimum_reached_without_market_support",
    explanation:
      "The offer is below the stated minimum and the counter does reach that floor, but no counter the market " +
      "evidence supports gets there. The increment that closes the gap must be argued on grounds other than " +
      "comparables. This is a hard counter, not a walk.",
  },
  PREFERENCE_DERIVED_COUNTER: {
    id: "R-09",
    name: "preference_derived_counter_no_market_evidence",
    explanation:
      "The ask is derived from the user's stated target and the chosen policy. No market evidence bounds " +
      "the axis it lands on, so nothing here says comparables support it; it must be argued on its own terms.",
  },
} as const satisfies Record<string, VerdictRule>;

export type VerdictRuleKey = keyof typeof VERDICT_RULES;
