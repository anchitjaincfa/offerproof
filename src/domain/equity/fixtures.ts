import { STANDARD_4Y_1Y_CLIFF, type VestingSchedule } from "@/contracts/offer";

/** The common shape: 25% at the 12-month cliff, then monthly to month 48. */
export const STANDARD_4Y: VestingSchedule = { ...STANDARD_4Y_1Y_CLIFF, acceleration: "double_trigger" };

/** A genuinely backloaded 5/15/40/40 grant — 80% of it lands after year two. */
export const BACKLOADED_4Y: VestingSchedule = {
  totalMonths: 48,
  cliffMonths: 12,
  tranches: [
    { startMonth: 12, endMonth: 12, cadence: "annual", fractionOfGrant: 0.05 },
    { startMonth: 24, endMonth: 24, cadence: "annual", fractionOfGrant: 0.15 },
    { startMonth: 36, endMonth: 36, cadence: "annual", fractionOfGrant: 0.4 },
    { startMonth: 48, endMonth: 48, cadence: "annual", fractionOfGrant: 0.4 },
  ],
  acceleration: "double_trigger",
};

/** 25% at the cliff, then quarterly. */
export const QUARTERLY_4Y: VestingSchedule = {
  totalMonths: 48,
  cliffMonths: 12,
  tranches: [
    { startMonth: 12, endMonth: 12, cadence: "annual", fractionOfGrant: 0.25 },
    { startMonth: 15, endMonth: 48, cadence: "quarterly", fractionOfGrant: 0.75 },
  ],
  acceleration: "double_trigger",
};

/** Monthly from month one, with a 12-month cliff holding the first year back. */
export const MONTHLY_WITH_CLIFF: VestingSchedule = {
  totalMonths: 48,
  cliffMonths: 12,
  tranches: [{ startMonth: 1, endMonth: 48, cadence: "monthly", fractionOfGrant: 1 }],
  acceleration: "none",
};

/** A parse failure: the tranches release only 90% of the grant. */
export const INCOMPLETE_TRANCHES: VestingSchedule = {
  totalMonths: 48,
  cliffMonths: 12,
  tranches: [
    { startMonth: 12, endMonth: 12, cadence: "annual", fractionOfGrant: 0.25 },
    { startMonth: 13, endMonth: 48, cadence: "monthly", fractionOfGrant: 0.65 },
  ],
  acceleration: "unknown",
};
