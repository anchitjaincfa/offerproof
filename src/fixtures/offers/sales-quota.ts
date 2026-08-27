/**
 * (c) Enterprise sales role: quota, ramp, draw and accelerators.
 *
 * The modelling question this fixture exists to pin down is the draw. This
 * letter's draw is NON-recoverable, so it is guaranteed money and becomes a
 * guaranteed_first_year_bonus of 6 x $10,000. Had it been recoverable it would
 * be an advance against future commission - not additional pay - and the parser
 * must add nothing for it. See the messy fixture for the unstated case.
 *
 * Cardinal Harbor Software is invented.
 */

import type { OfferFixture } from "./types";

const rawText = `CARDINAL HARBOR SOFTWARE, INC.
2100 Congress Avenue, Austin, TX 78701

September 8, 2027

Dear Tomas Beckley,

Cardinal Harbor Software, Inc. is pleased to offer you the position of Enterprise Account Executive, reporting to the Regional Vice President, Central. Your work location will be Austin, TX. You will work onsite.

Base salary. Your annual base salary will be $130,000 per year, paid semi-monthly.

Variable compensation. Your target variable compensation is $130,000 per year, earned as commission against an annual quota of $1,800,000 in new annual recurring revenue. Your on-target earnings are therefore $260,000.

Ramp. You will have a ramp period of six months during which quota is reduced according to the ramp schedule attached as Exhibit A.

Draw. During your first six months you will receive a non-recoverable draw of $10,000 per month. This draw is guaranteed and will not be recovered from future commission earnings.

Accelerators. Commission on bookings above 100% of quota is paid at 1.8x the standard commission rate for the remainder of the fiscal year.

Commission is governed by the Cardinal Harbor Sales Compensation Plan, which the Company may amend at its discretion.

Start date. Your anticipated start date is October 5, 2027.

Please respond by September 19, 2027.

Your employment with Cardinal Harbor Software, Inc. is at-will employment. This letter is governed by the laws of the State of Texas.

Regards,
Nadia Korsgaard
VP, Revenue Operations
`;

export const salesQuotaFixture: OfferFixture = {
  key: "sales-quota",
  label: "Enterprise sales offer with quota, ramp, draw and accelerators",
  purpose:
    "Variable compensation maps to the recurring axis carrying its quota and " +
    "ramp context, and a NON-recoverable draw becomes guaranteed first-year cash.",
  rawText,
  expectedOffer: {
    employerName: "Cardinal Harbor Software, Inc.",
    roleTitle: "Enterprise Account Executive",
    level: null,
    locationLabel: "Austin, TX",
    workMode: "onsite",
    jurisdiction: "US-TX",
    startDate: "2027-10-05",
    deadlineAt: "2027-09-19",
    components: [
      { kind: "base_salary", value: { mode: "absolute", units: 130_000 } },
      {
        kind: "target_bonus",
        value: { mode: "absolute", units: 130_000 },
        notesMatch: /quota of \$1,800,000|ramp|accelerator/i,
      },
      {
        kind: "guaranteed_first_year_bonus",
        value: { mode: "absolute", units: 60_000 },
        notesMatch: /non-recoverable/i,
      },
    ],
    equity: null,
  },
  expectedFields: [
    { path: "employerName", value: "Cardinal Harbor Software, Inc.", minConfidence: 0.9, requiresSpan: true },
    { path: "roleTitle", value: "Enterprise Account Executive", minConfidence: 0.85, requiresSpan: true },
    { path: "components[base_salary].amount", value: 130_000, minConfidence: 0.9, requiresSpan: true },
    { path: "sales.annualQuota", value: 1_800_000, minConfidence: 0.8, requiresSpan: true },
    { path: "sales.targetVariable", value: 130_000, minConfidence: 0.8, requiresSpan: true },
    { path: "sales.rampMonths", value: 6, minConfidence: 0.8, requiresSpan: true },
    { path: "sales.drawMonthly", value: 10_000, minConfidence: 0.8, requiresSpan: true },
    { path: "sales.drawRecoverable", value: false, minConfidence: 0.8, requiresSpan: true },
    { path: "sales.drawMonths", value: 6, minConfidence: 0.8, requiresSpan: true },
    { path: "sales.acceleratorMultiple", value: 1.8, minConfidence: 0.7, requiresSpan: true },
    { path: "startDate", value: "2027-10-05", minConfidence: 0.9, requiresSpan: true },
    { path: "deadlineAt", value: "2027-09-19", minConfidence: 0.9, requiresSpan: true },
    { path: "jurisdiction", value: "US-TX", minConfidence: 0.8, requiresSpan: true },
  ],
  mustBeNull: [],
  expectedFindingKeys: ["parser:at_will"],
};
