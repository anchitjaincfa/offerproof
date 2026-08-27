/**
 * Money is an integer count of MICROUNITS of a currency's major unit.
 * 1 USD = 1_000_000 micros. Never a float: floats silently lose cents across
 * a four-year NPV and this product's entire claim is that its numbers are right.
 */
export const MICROS_PER_UNIT = 1_000_000n;

export type CurrencyCode = "USD";

export interface Money {
  readonly micros: bigint;
  readonly currency: CurrencyCode;
}

export type Recurrence = "annual" | "one_time";

/** Component kinds, split by axis. Axis membership is a property of the kind. */
export type ComponentKind =
  | "base_salary"
  | "target_bonus"
  | "fixed_recurring_cash"
  | "signing_bonus"
  | "relocation"
  | "guaranteed_first_year_bonus"
  | "forfeited_comp_buyout"
  | "equity_grant"
  | "equity_refresh";

export type Axis = "A_recurring_cash" | "B_one_time_cash" | "C_equity";

export const AXIS_OF: Readonly<Record<ComponentKind, Axis>> = {
  base_salary: "A_recurring_cash",
  target_bonus: "A_recurring_cash",
  fixed_recurring_cash: "A_recurring_cash",
  signing_bonus: "B_one_time_cash",
  relocation: "B_one_time_cash",
  guaranteed_first_year_bonus: "B_one_time_cash",
  forfeited_comp_buyout: "B_one_time_cash",
  equity_grant: "C_equity",
  equity_refresh: "C_equity",
};
