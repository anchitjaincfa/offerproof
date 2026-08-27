/**
 * Shared across the tax and equity modules so that a filing status can never
 * drift out of sync between an AMT estimate and an income-tax estimate.
 */
export type FilingStatus = "single" | "married_joint" | "head_of_household";

export const FILING_STATUSES: readonly FilingStatus[] = ["single", "married_joint", "head_of_household"];

/**
 * Every figure this module produces is an ESTIMATE. It is not a tax return, it
 * is not tax advice, and it is not a substitute for a professional. That label
 * travels with the number in the type system, not just in a footnote.
 */
export const TAX_ESTIMATE_DISCLAIMER =
  "ESTIMATE ONLY. This is a simplified marginal model for comparing offers, not a tax calculation. " +
  "It ignores credits, itemized deductions beyond the standard deduction, local taxes, retirement and " +
  "benefit elections, and every individual circumstance. It is not tax advice.";

export type Supported<T> =
  | ({ readonly supported: true } & T)
  | { readonly supported: false; readonly reason: string };
