import type { Money } from "@/contracts/money";
import { ZERO, add, atLeastZero, money, scale, sub, toUnits } from "@/domain/money/money";
import { type FilingStatus, TAX_ESTIMATE_DISCLAIMER } from "./types";

export interface Bracket {
  /** Lower bound of the bracket, in whole dollars of taxable income. */
  readonly from: number;
  /** Upper bound, or null for the top bracket. */
  readonly to: number | null;
  readonly rate: number;
}

/**
 * 2026 federal ordinary-income brackets and standard deduction.
 * Figures are the inflation-adjusted 2026 amounts; treat them as an estimate and
 * re-check them against the current Revenue Procedure before a tax year rolls over.
 */
export const FEDERAL_2026: Readonly<Record<FilingStatus, readonly Bracket[]>> = {
  single: [
    { from: 0, to: 12_400, rate: 0.1 },
    { from: 12_400, to: 50_400, rate: 0.12 },
    { from: 50_400, to: 105_700, rate: 0.22 },
    { from: 105_700, to: 201_775, rate: 0.24 },
    { from: 201_775, to: 256_225, rate: 0.32 },
    { from: 256_225, to: 640_600, rate: 0.35 },
    { from: 640_600, to: null, rate: 0.37 },
  ],
  married_joint: [
    { from: 0, to: 24_800, rate: 0.1 },
    { from: 24_800, to: 100_800, rate: 0.12 },
    { from: 100_800, to: 211_400, rate: 0.22 },
    { from: 211_400, to: 403_550, rate: 0.24 },
    { from: 403_550, to: 512_450, rate: 0.32 },
    { from: 512_450, to: 768_700, rate: 0.35 },
    { from: 768_700, to: null, rate: 0.37 },
  ],
  head_of_household: [
    { from: 0, to: 17_700, rate: 0.1 },
    { from: 17_700, to: 67_450, rate: 0.12 },
    { from: 67_450, to: 105_700, rate: 0.22 },
    { from: 105_700, to: 201_750, rate: 0.24 },
    { from: 201_750, to: 256_200, rate: 0.32 },
    { from: 256_200, to: 640_600, rate: 0.35 },
    { from: 640_600, to: null, rate: 0.37 },
  ],
};

export const STANDARD_DEDUCTION_2026: Readonly<Record<FilingStatus, number>> = {
  single: 16_100,
  married_joint: 32_200,
  head_of_household: 24_150,
};

/** 2026 payroll-tax parameters. */
export const FICA_2026 = {
  socialSecurityRate: 0.062,
  socialSecurityWageBase: 184_500,
  medicareRate: 0.0145,
  additionalMedicareRate: 0.009,
  additionalMedicareThreshold: {
    single: 200_000,
    married_joint: 250_000,
    head_of_household: 200_000,
  },
} as const;

export interface BracketSlice {
  readonly rate: number;
  readonly incomeInBracket: Money;
  readonly taxFromBracket: Money;
}

export interface FederalEstimate {
  readonly grossWages: Money;
  readonly deduction: Money;
  readonly taxableIncome: Money;
  readonly tax: Money;
  readonly marginalRate: number;
  readonly effectiveRateOnGross: number;
  readonly slices: readonly BracketSlice[];
  readonly disclaimer: string;
}

/** The marginal rate that applies to the NEXT dollar of taxable income. */
export function marginalFederalRate(taxableIncome: Money, filingStatus: FilingStatus): number {
  const income = toUnits(taxableIncome);
  const brackets = FEDERAL_2026[filingStatus];
  for (const b of brackets) {
    if (b.to === null || income < b.to) return b.rate;
  }
  return brackets[brackets.length - 1]!.rate;
}

/**
 * A simple, honest federal marginal model.
 *
 * "Honest" here means it does exactly what it says and nothing more: standard
 * deduction, ordinary brackets, no credits, no phaseouts. A model that quietly
 * guessed at credits would produce a number nobody could check.
 */
export function federalIncomeTax(args: {
  grossWages: Money;
  filingStatus: FilingStatus;
  /** 401(k), HSA and similar pre-tax elections. */
  preTaxDeductions?: Money;
  /** Overrides the standard deduction when the caller knows better. */
  deductionOverride?: Money | null;
}): FederalEstimate {
  const { grossWages, filingStatus } = args;
  const preTax = args.preTaxDeductions ?? ZERO;
  const deduction = args.deductionOverride ?? money(STANDARD_DEDUCTION_2026[filingStatus]);
  const taxableIncome = atLeastZero(sub(sub(grossWages, preTax), deduction));

  const slices: BracketSlice[] = [];
  let tax = ZERO;
  const income = toUnits(taxableIncome);
  for (const b of FEDERAL_2026[filingStatus]) {
    if (income <= b.from) break;
    const upper = b.to === null ? income : Math.min(income, b.to);
    const inBracket = money(upper - b.from);
    const fromBracket = scale(inBracket, b.rate);
    slices.push({ rate: b.rate, incomeInBracket: inBracket, taxFromBracket: fromBracket });
    tax = add(tax, fromBracket);
  }

  return {
    grossWages,
    deduction,
    taxableIncome,
    tax,
    marginalRate: marginalFederalRate(taxableIncome, filingStatus),
    effectiveRateOnGross: grossWages.micros === 0n ? 0 : toUnits(tax) / toUnits(grossWages),
    slices,
    disclaimer: TAX_ESTIMATE_DISCLAIMER,
  };
}

export interface FicaEstimate {
  readonly socialSecurity: Money;
  readonly medicare: Money;
  readonly additionalMedicare: Money;
  readonly total: Money;
  readonly disclaimer: string;
}

export function ficaTax(args: { grossWages: Money; filingStatus: FilingStatus }): FicaEstimate {
  const wages = toUnits(args.grossWages);
  const ssBase = Math.min(wages, FICA_2026.socialSecurityWageBase);
  const socialSecurity = scale(money(ssBase), FICA_2026.socialSecurityRate);
  const medicare = scale(args.grossWages, FICA_2026.medicareRate);
  const threshold = FICA_2026.additionalMedicareThreshold[args.filingStatus];
  const additionalMedicare = scale(
    money(Math.max(0, wages - threshold)),
    FICA_2026.additionalMedicareRate,
  );
  return {
    socialSecurity,
    medicare,
    additionalMedicare,
    total: add(add(socialSecurity, medicare), additionalMedicare),
    disclaimer: TAX_ESTIMATE_DISCLAIMER,
  };
}
