/**
 * (b) Series-B startup, ISO grant, equity quoted at the PREFERRED price.
 *
 * This is the fixture that matters most. The letter puts a large, confident
 * dollar figure on the grant by multiplying the option count by the price
 * investors paid for PREFERRED stock in the last round. The candidate is being
 * granted options on COMMON stock, which sits behind that preferred in a
 * liquidation and is worth materially less - the company's own 409A says so, and
 * this letter states both numbers.
 *
 * The parser must record quotedBasis: "preferred_price", which is what lets
 * everything downstream refuse to carry $1,020,000 forward as an equity value.
 *
 * Volta Ridge Labs is invented.
 */

import type { OfferFixture } from "./types";

const rawText = `Volta Ridge Labs, Inc.
88 Bryant Street, Suite 400
San Francisco, CA 94107

June 15, 2027

Dear Marcus Oyelaran,

Volta Ridge Labs, Inc. is delighted to offer you the position of Senior Backend Engineer. You will report to the VP of Engineering. We are a fully remote team, and you will be based in San Francisco, CA.

Base compensation. Your annual base salary will be $186,000 per year, payable semi-monthly.

Equity. Subject to approval by the Board of Directors, you will be granted an option to purchase 60,000 shares of the Company's common stock under our 2024 Equity Incentive Plan. The options will be granted as incentive stock options to the maximum extent permitted by law. The exercise price will be $2.35 per share, equal to the fair market value of our common stock as determined by the Board in its most recent 409A valuation.

Based on the $17.00 per share price of our most recent Series B preferred financing, this grant has a value of $1,020,000.

The options vest over four years, with a one-year cliff. 25% of the shares subject to the option will vest on the first anniversary of your vesting commencement date, and 1/48th of the shares will vest monthly thereafter, subject to your continued service.

There is no acceleration of vesting upon a change of control.

Start date. We would like you to begin on July 20, 2027.

This offer expires on June 26, 2027.

Your employment with Volta Ridge Labs, Inc. is at-will employment. As a condition of employment you will be asked to sign our standard confidential information and invention assignment agreement, which includes a non-solicitation covenant.

Warmly,
Elena Fitzhugh
Chief Executive Officer
`;

export const seriesbIsoPreferredFixture: OfferFixture = {
  key: "seriesb-iso-preferred",
  label: "Series-B ISO offer quoted at the preferred price",
  purpose:
    "The letter values a common-stock option grant using the preferred share " +
    "price from the last round. quotedBasis must come back 'preferred_price' so " +
    "the quoted $1,020,000 is never carried forward as an equity value.",
  rawText,
  expectedOffer: {
    employerName: "Volta Ridge Labs, Inc.",
    roleTitle: "Senior Backend Engineer",
    level: "Senior",
    locationLabel: "San Francisco, CA",
    workMode: "remote",
    jurisdiction: "US-CA",
    startDate: "2027-07-20",
    deadlineAt: "2027-06-26",
    components: [{ kind: "base_salary", value: { mode: "absolute", units: 186_000 } }],
    equity: {
      instrument: "ISO",
      units: 60_000,
      strikeUnits: 2.35,
      quotedValueUnits: 1_020_000,
      quotedBasis: "preferred_price",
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
    { path: "employerName", value: "Volta Ridge Labs, Inc.", minConfidence: 0.9, requiresSpan: true },
    { path: "roleTitle", value: "Senior Backend Engineer", minConfidence: 0.85, requiresSpan: true },
    { path: "components[base_salary].amount", value: 186_000, minConfidence: 0.9, requiresSpan: true },
    { path: "equity.instrument", value: "ISO", minConfidence: 0.75, requiresSpan: true },
    { path: "equity.units", value: 60_000, minConfidence: 0.85, requiresSpan: true },
    { path: "equity.strike", value: 2.35, minConfidence: 0.85, requiresSpan: true },
    { path: "equity.quotedValue", value: 1_020_000, minConfidence: 0.8, requiresSpan: true },
    // The whole point of this fixture.
    { path: "equity.quotedBasis", value: "preferred_price", minConfidence: 0.85, requiresSpan: true },
    { path: "equity.vesting.totalMonths", value: 48, minConfidence: 0.85, requiresSpan: true },
    { path: "equity.vesting.cliffMonths", value: 12, minConfidence: 0.85, requiresSpan: true },
    { path: "startDate", value: "2027-07-20", minConfidence: 0.9, requiresSpan: true },
    { path: "deadlineAt", value: "2027-06-26", minConfidence: 0.9, requiresSpan: true },
  ],
  mustBeNull: [],
  expectedFindingKeys: [
    "parser:equity_quoted_at_preferred_price",
    "parser:equity_has_strike_price",
    "parser:equity_board_approval",
    "parser:exploding_offer",
    "parser:at_will",
    "parser:non_compete",
  ],
};
