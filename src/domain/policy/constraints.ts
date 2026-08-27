/**
 * Every constraint that can bind an ask has a stable name. `constraintsApplied`
 * on the decision names each one that actually bound, so a reader can always ask
 * "why is the number this and not larger" and get an answer instead of a vibe.
 */
export const CONSTRAINT = {
  RECURRING_CEILING: "recurring_evidence_ceiling_bound_delta_a",
  RECURRING_CEILING_ABSENT: "recurring_evidence_absent_ask_not_evidence_bounded",
  ONE_TIME_CEILING: "one_time_evidence_ceiling_bound_delta_b",
  ONE_TIME_EVIDENCE_ABSENT: "one_time_evidence_absent_no_b_headroom",
  EQUITY_CONVERSION_ABSENT: "equity_npv_conversion_absent_c_axis_skipped",
  EQUITY_UNITS_CEILING: "equity_units_ceiling_bound_delta_c",
  EQUITY_CEILING_ABSENT: "equity_units_ceiling_absent_equity_ask_not_evidence_bounded",
  EQUITY_VALUE_UNKNOWN: "equity_value_unknown_offered_units_not_valued",
  OFFER_NOT_FULLY_PRICED: "offer_contains_unpriced_components",
  RECURRING_IS_LOWER_BOUND: "recurring_cash_is_a_lower_bound_gap_may_be_overstated",
  ONE_TIME_IS_LOWER_BOUND: "one_time_cash_is_a_lower_bound",
  STRETCH_AUTHORIZED: "stretch_authorized_ask_exceeds_evidence_ceiling",
  STRETCH_NOT_AUTHORIZED: "stretch_not_authorized_residual_left_unallocated",
  NO_TARGET_GAP: "no_target_gap_lambda_anchor_not_applied",
  UPSIDE_FROM_USER: "upside_request_from_user_stated_target",
  UPSIDE_FROM_EVIDENCE: "upside_request_from_evidence_anchor",
  UPSIDE_UNAVAILABLE: "upside_requested_but_no_anchor_available",
  MINIMUM_UNREACHABLE: "minimum_not_reachable_from_evidence_supported_counter",
  MINIMUM_FLOOR_SUPPORTED: "minimum_floor_seeded_recurring_ask_within_evidence_ceiling",
  MINIMUM_FLOOR_CEILING_BOUND: "minimum_floor_seeded_recurring_ask_capped_at_evidence_ceiling",
  MINIMUM_RAISED_ASK: "minimum_floor_raised_ask_above_evidence_ceiling",
  MINIMUM_ABOVE_TARGET: "minimum_exceeds_target_in_same_domain",
  SUBSTITUTION_ALLOWED: "recurring_minimum_may_be_met_by_one_time_or_equity",
  SUBSTITUTION_DISALLOWED: "recurring_minimum_requires_recurring_cash",
  BASE_FLOOR: "requested_base_floored_at_offered_base",
  EQUITY_UPLIFT_FROM_PREFS: "equity_uplift_from_user_supplied_policy_table",
  EQUITY_UPLIFT_DEFAULT: "equity_uplift_default_applied_not_user_chosen",
  ONE_TIME_MINIMUM_UNREACHED: "one_time_minimum_not_reached_by_evidence_supported_counter",
  ONE_TIME_MINIMUM_FLOOR_SUPPORTED: "one_time_minimum_floor_seeded_ask_within_evidence_ceiling",
  ONE_TIME_MINIMUM_FLOOR_CEILING_BOUND: "one_time_minimum_floor_seeded_ask_capped_at_evidence_ceiling",
  ONE_TIME_MINIMUM_RAISED: "one_time_minimum_raised_ask_above_evidence_ceiling",
  WALK_OVERRIDE: "walk_rule:explicit_user_override",
  WALK_DISQUALIFIER: "walk_rule:hard_disqualifier",
  WALK_BELOW_MINIMUM: "walk_rule:offer_below_minimum_and_no_supported_counter",
} as const;

export const CALC = {
  TARGET_GAP: "calc:A:target_gap",
  OPENING_IMPROVEMENT: "calc:A:opening_improvement_gap_over_lambda",
  DELTA_A: "calc:A:recurring_allocation",
  DELTA_B: "calc:B:one_time_allocation_bridged",
  DELTA_C: "calc:C:equity_units_from_labelled_npv",
  REQUESTED_BASE: "calc:A:ask_pushed_down_to_base",
  EQUITY_UPLIFT: "calc:C:policy_equity_uplift",
  UPSIDE: "calc:A:upside_request_no_lambda",
  MINIMUM_CHECK: "calc:M:minimum_feasibility",
  MINIMUM_FLOOR: "calc:M:minimum_floor_ask",
} as const;
