/**
 * (a) Large public employer, RSU grant, clean 4-year / 1-year-cliff vest.
 *
 * The straightforward case: everything is stated, the equity is valued against a
 * public market price, and the schedule is the standard shape. If the parser
 * cannot get this one exactly right, nothing else it says is worth reading.
 *
 * Meridian Grove Technologies is invented.
 */

import type { OfferFixture } from "./types";

const rawText = `MERIDIAN GROVE TECHNOLOGIES, INC.
480 Cascade Parkway, Mountain View, CA 94043

February 9, 2027

Dear Priya Raman,

Meridian Grove Technologies, Inc. is pleased to offer you the position of Staff Software Engineer, reporting to the Senior Director of Infrastructure. Your internal level will be L6.

Work Location: Mountain View, CA
You will work hybrid, with three days per week in the office.

COMPENSATION

Your annual base salary will be $245,000 per year, paid semi-monthly in accordance with the Company's standard payroll practices.

You will be eligible to participate in the Company's annual performance bonus plan, with a target bonus of 20% of your annual base salary. Bonus payments are determined by company and individual performance.

You will receive a one-time signing bonus of $75,000, payable in the first regular payroll cycle following your start date and subject to applicable withholdings. Should you voluntarily resign or be terminated for cause within twelve months of your start date, you agree to repay the signing bonus in full.

Relocation assistance of up to $30,000 is available to you through our relocation provider.

EQUITY

Subject to approval by the Board of Directors, you will be granted 4,200 restricted stock units of Meridian Grove Technologies, Inc. common stock. Based on the average closing price of our common stock on NASDAQ over the twenty trading days preceding the date of this letter, this grant has an approximate value of $912,000.

The grant vests over four years, with 25% vesting on the first anniversary of your start date and the remainder vesting monthly thereafter over the following thirty-six months. There is no acceleration of vesting upon a change of control.

OTHER TERMS

Your anticipated start date is March 23, 2027.

This offer expires on February 20, 2027. Please sign and return this letter by that date.

Your employment with Meridian Grove Technologies, Inc. is at-will employment and may be terminated by either party at any time. This letter is governed by the laws of the State of California. Any dispute arising out of your employment will be resolved by binding arbitration.

Sincerely,
Dana Whitfield
Head of Talent
`;

export const bigtechRsuFixture: OfferFixture = {
  key: "bigtech-rsu",
  label: "Public-company RSU offer, standard vest",
  purpose:
    "Every field is stated plainly, so the parser must extract all of them and " +
    "reproduce the standard 4-year / 1-year-cliff schedule exactly.",
  rawText,
  expectedOffer: {
    employerName: "Meridian Grove Technologies, Inc.",
    roleTitle: "Staff Software Engineer",
    level: "L6",
    locationLabel: "Mountain View, CA",
    workMode: "hybrid",
    jurisdiction: "US-CA",
    startDate: "2027-03-23",
    deadlineAt: "2027-02-20",
    components: [
      { kind: "base_salary", value: { mode: "absolute", units: 245_000 } },
      { kind: "target_bonus", value: { mode: "percent_of_base", percentOfBase: 0.2 } },
      {
        kind: "signing_bonus",
        value: { mode: "absolute", units: 75_000 },
        notesMatch: /repayment or clawback/i,
      },
      {
        kind: "relocation",
        value: { mode: "absolute", units: 30_000 },
        notesMatch: /maximum/i,
      },
    ],
    equity: {
      instrument: "RSU",
      units: 4_200,
      strikeUnits: null,
      quotedValueUnits: 912_000,
      quotedBasis: "public_market",
      vesting: {
        totalMonths: 48,
        cliffMonths: 12,
        acceleration: "none",
        tranches: [
          { startMonth: 12, endMonth: 12, cadence: "annual", fractionOfGrant: 0.25 },
          { startMonth: 13, endMonth: 48, cadence: "monthly", fractionOfGrant: 0.75 },
        ],
      },
    },
  },
  expectedFields: [
    { path: "employerName", value: "Meridian Grove Technologies, Inc.", minConfidence: 0.9, requiresSpan: true },
    { path: "roleTitle", value: "Staff Software Engineer", minConfidence: 0.9, requiresSpan: true },
    { path: "level", value: "L6", minConfidence: 0.9, requiresSpan: true },
    { path: "workMode", value: "hybrid", minConfidence: 0.8, requiresSpan: true },
    { path: "components[base_salary].amount", value: 245_000, minConfidence: 0.9, requiresSpan: true },
    { path: "components[target_bonus].percentOfBase", value: 0.2, minConfidence: 0.85, requiresSpan: true },
    { path: "components[signing_bonus].amount", value: 75_000, minConfidence: 0.85, requiresSpan: true },
    { path: "components[relocation].amount", value: 30_000, minConfidence: 0.6, requiresSpan: true },
    { path: "equity.units", value: 4_200, minConfidence: 0.85, requiresSpan: true },
    { path: "equity.instrument", value: "RSU", minConfidence: 0.85, requiresSpan: true },
    { path: "equity.quotedValue", value: 912_000, minConfidence: 0.8, requiresSpan: true },
    { path: "equity.quotedBasis", value: "public_market", minConfidence: 0.8, requiresSpan: true },
    { path: "equity.vesting.totalMonths", value: 48, minConfidence: 0.85, requiresSpan: true },
    { path: "equity.vesting.cliffMonths", value: 12, minConfidence: 0.85, requiresSpan: true },
    { path: "equity.vesting.acceleration", value: "none", minConfidence: 0.85, requiresSpan: true },
    { path: "startDate", value: "2027-03-23", minConfidence: 0.9, requiresSpan: true },
    { path: "deadlineAt", value: "2027-02-20", minConfidence: 0.9, requiresSpan: true },
    { path: "jurisdiction", value: "US-CA", minConfidence: 0.8, requiresSpan: true },
  ],
  mustBeNull: ["equity.strike"],
  expectedFindingKeys: [
    "parser:signing_bonus_clawback",
    "parser:exploding_offer",
    "parser:at_will",
    "parser:mandatory_arbitration",
    "parser:equity_board_approval",
  ],
};
