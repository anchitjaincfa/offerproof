import { describe, expect, it } from "vitest";
import { money, toUnits } from "@/domain/money/money";
import { COST_OF_LIVING_INDEX, costOfLivingIndex, equivalentPay, supportedMetros } from "./cost-of-living";
import { FEDERAL_2026, FICA_2026, STANDARD_DEDUCTION_2026, federalIncomeTax, ficaTax, marginalFederalRate } from "./federal";
import { estimateNetPay } from "./net-pay";
import { STATE_EFFECTIVE_RATES_2026, isStateSupported, stateIncomeTax, supportedStateCodes } from "./state";
import { FILING_STATUSES, TAX_ESTIMATE_DISCLAIMER } from "./types";

describe("federal 2026 brackets", () => {
  it("computes a known bracket stack exactly", () => {
    const r = federalIncomeTax({ grossWages: money(250_000), filingStatus: "single" });
    expect(toUnits(r.deduction)).toBe(STANDARD_DEDUCTION_2026.single);
    expect(toUnits(r.taxableIncome)).toBe(233_900);
    // 1,240 + 4,560 + 12,166 + 23,058 + 10,280
    expect(toUnits(r.tax)).toBe(51_304);
    expect(r.marginalRate).toBe(0.32);
    expect(r.effectiveRateOnGross).toBeCloseTo(51_304 / 250_000, 10);
    expect(r.slices).toHaveLength(5);
    expect(r.disclaimer).toBe(TAX_ESTIMATE_DISCLAIMER);
  });

  it("sums its own slices", () => {
    for (const filingStatus of FILING_STATUSES) {
      for (const gross of [40_000, 120_000, 250_000, 700_000, 2_000_000]) {
        const r = federalIncomeTax({ grossWages: money(gross), filingStatus });
        const summed = r.slices.reduce((a, s) => a + s.taxFromBracket.micros, 0n);
        expect(summed).toBe(r.tax.micros);
      }
    }
  });

  it("has contiguous, ascending brackets for every filing status", () => {
    for (const filingStatus of FILING_STATUSES) {
      const bs = FEDERAL_2026[filingStatus];
      expect(bs[0]!.from).toBe(0);
      expect(bs[bs.length - 1]!.to).toBeNull();
      for (let i = 1; i < bs.length; i++) {
        expect(bs[i]!.from).toBe(bs[i - 1]!.to);
        expect(bs[i]!.rate).toBeGreaterThan(bs[i - 1]!.rate);
      }
    }
  });

  it("reads the marginal rate off the next dollar, not the last one", () => {
    expect(marginalFederalRate(money(12_399), "single")).toBe(0.1);
    expect(marginalFederalRate(money(12_400), "single")).toBe(0.12);
    expect(marginalFederalRate(money(640_600), "single")).toBe(0.37);
    expect(marginalFederalRate(money(100_000), "married_joint")).toBe(0.12);
  });

  it("owes nothing below the standard deduction", () => {
    const r = federalIncomeTax({ grossWages: money(10_000), filingStatus: "single" });
    expect(r.taxableIncome.micros).toBe(0n);
    expect(r.tax.micros).toBe(0n);
    expect(r.effectiveRateOnGross).toBe(0);
  });

  it("lets pre-tax deductions reduce taxable income", () => {
    const plain = federalIncomeTax({ grossWages: money(250_000), filingStatus: "single" });
    const with401k = federalIncomeTax({
      grossWages: money(250_000),
      filingStatus: "single",
      preTaxDeductions: money(23_500),
    });
    expect(with401k.taxableIncome.micros).toBeLessThan(plain.taxableIncome.micros);
    // 23,500 sheltered at the 32% marginal rate = 7,520
    expect(toUnits(plain.tax) - toUnits(with401k.tax)).toBeCloseTo(7_520, 6);
  });

  it("taxes a married-joint filer less than a single filer on the same wages", () => {
    const single = federalIncomeTax({ grossWages: money(250_000), filingStatus: "single" });
    const joint = federalIncomeTax({ grossWages: money(250_000), filingStatus: "married_joint" });
    expect(joint.tax.micros).toBeLessThan(single.tax.micros);
  });
});

describe("FICA 2026", () => {
  it("caps social security at the wage base and adds the Medicare surtax", () => {
    const r = ficaTax({ grossWages: money(250_000), filingStatus: "single" });
    expect(toUnits(r.socialSecurity)).toBeCloseTo(FICA_2026.socialSecurityWageBase * 0.062, 6);
    expect(toUnits(r.medicare)).toBeCloseTo(3_625, 6);
    expect(toUnits(r.additionalMedicare)).toBeCloseTo(450, 6);
    expect(toUnits(r.total)).toBeCloseTo(11_439 + 3_625 + 450, 6);
  });

  it("does not grow social security past the wage base", () => {
    const a = ficaTax({ grossWages: money(184_500), filingStatus: "single" });
    const b = ficaTax({ grossWages: money(900_000), filingStatus: "single" });
    expect(b.socialSecurity.micros).toBe(a.socialSecurity.micros);
    expect(b.medicare.micros).toBeGreaterThan(a.medicare.micros);
  });

  it("uses a higher surtax threshold for joint filers", () => {
    const single = ficaTax({ grossWages: money(240_000), filingStatus: "single" });
    const joint = ficaTax({ grossWages: money(240_000), filingStatus: "married_joint" });
    expect(joint.additionalMedicare.micros).toBe(0n);
    expect(single.additionalMedicare.micros).toBeGreaterThan(0n);
  });
});

describe("state effective rates", () => {
  it("covers the largest states and returns a real zero for no-income-tax states", () => {
    expect(supportedStateCodes().length).toBeGreaterThanOrEqual(12);
    for (const code of ["CA", "TX", "FL", "NY", "PA", "IL", "OH", "GA", "NC", "MI", "NJ", "VA"]) {
      expect(isStateSupported(code)).toBe(true);
    }
    const tx = stateIncomeTax({ grossWages: money(250_000), stateCode: "TX" });
    expect(tx.supported).toBe(true);
    if (tx.supported) {
      expect(tx.tax.micros).toBe(0n);
      expect(tx.rate.note).toContain("No state income tax");
    }
  });

  it("applies the flat effective rate", () => {
    const ca = stateIncomeTax({ grossWages: money(250_000), stateCode: "ca" });
    expect(ca.supported).toBe(true);
    if (ca.supported) expect(toUnits(ca.tax)).toBeCloseTo(250_000 * 0.075, 6);
  });

  it("returns unsupported with a reason instead of inventing an average", () => {
    const wy = stateIncomeTax({ grossWages: money(250_000), stateCode: "WY" });
    expect(wy.supported).toBe(false);
    if (!wy.supported) {
      expect(wy.reason).toContain("WY");
      expect(wy.reason).toContain("CA");
    }
    expect(isStateSupported("WY")).toBe(false);
  });

  it("keeps every rate plausible and annotated", () => {
    for (const [code, rate] of Object.entries(STATE_EFFECTIVE_RATES_2026)) {
      expect(rate.code).toBe(code);
      expect(rate.effectiveRate).toBeGreaterThanOrEqual(0);
      expect(rate.effectiveRate).toBeLessThan(0.15);
      expect(rate.note.length).toBeGreaterThan(10);
    }
  });
});

describe("combined net pay", () => {
  it("stacks federal, FICA and state", () => {
    const r = estimateNetPay({ grossWages: money(250_000), filingStatus: "single", stateCode: "CA" });
    expect(toUnits(r.federal.tax)).toBe(51_304);
    expect(toUnits(r.totalTax)).toBeCloseTo(51_304 + 15_514 + 18_750, 4);
    expect(toUnits(r.net)).toBeCloseTo(250_000 - (51_304 + 15_514 + 18_750), 4);
    expect(r.stateTaxOmitted).toBe(false);
    expect(r.effectiveRate).toBeGreaterThan(0.3);
  });

  it("flags an omitted state tax rather than passing it off as zero", () => {
    const r = estimateNetPay({ grossWages: money(250_000), filingStatus: "single", stateCode: "WY" });
    expect(r.stateTaxOmitted).toBe(true);
    expect(r.state.supported).toBe(false);
    // Texas is genuinely zero; Wyoming is merely unknown. The flag is the difference.
    const tx = estimateNetPay({ grossWages: money(250_000), filingStatus: "single", stateCode: "TX" });
    expect(tx.stateTaxOmitted).toBe(false);
    expect(tx.totalTax.micros).toBe(r.totalTax.micros);
  });

  it("labels every result as an estimate", () => {
    const r = estimateNetPay({ grossWages: money(180_000), filingStatus: "married_joint", stateCode: "NY" });
    expect(r.disclaimer).toContain("not tax advice");
    expect(r.federal.disclaimer).toContain("ESTIMATE ONLY");
    expect(r.fica.disclaimer).toContain("ESTIMATE ONLY");
  });
});

describe("cost of living", () => {
  it("indexes the major metros against a US average of 100", () => {
    expect(COST_OF_LIVING_INDEX["US average"]).toBe(100);
    expect(supportedMetros().length).toBeGreaterThanOrEqual(20);
    expect(costOfLivingIndex("San Francisco, CA")).toBeGreaterThan(150);
    expect(costOfLivingIndex("Nowhere, ZZ")).toBeNull();
  });

  it("translates pay between metros to hold purchasing power constant", () => {
    const r = equivalentPay({ amount: money(250_000), fromMetro: "San Francisco, CA", toMetro: "Austin, TX" });
    expect(r.supported).toBe(true);
    if (r.supported) {
      expect(r.ratio).toBeCloseTo(103 / 169, 10);
      expect(toUnits(r.equivalentAmount)).toBeCloseTo((250_000 * 103) / 169, 2);
      expect(r.caveat).toContain("blunt instrument");
    }
  });

  it("is symmetric in the round trip, up to rounding", () => {
    const out = equivalentPay({ amount: money(200_000), fromMetro: "Chicago, IL", toMetro: "Seattle, WA" });
    expect(out.supported).toBe(true);
    if (!out.supported) return;
    const back = equivalentPay({ amount: out.equivalentAmount, fromMetro: "Seattle, WA", toMetro: "Chicago, IL" });
    expect(back.supported).toBe(true);
    if (back.supported) expect(toUnits(back.equivalentAmount)).toBeCloseTo(200_000, 3);
  });

  it("refuses an unknown metro on either side", () => {
    const a = equivalentPay({ amount: money(100_000), fromMetro: "Nowhere, ZZ", toMetro: "Austin, TX" });
    expect(a.supported).toBe(false);
    if (!a.supported) expect(a.reason).toContain("Nowhere, ZZ");
    const b = equivalentPay({ amount: money(100_000), fromMetro: "Austin, TX", toMetro: "Nowhere, ZZ" });
    expect(b.supported).toBe(false);
  });
});
