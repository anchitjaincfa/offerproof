import { describe, expect, it } from "vitest";
import { money, toUnits } from "@/domain/money/money";
import { makeEquity } from "@/domain/normalize/fixtures";
import {
  AMT_2026,
  TYPICAL_409A_DISCOUNT,
  VESTING_FRACTION_TOLERANCE,
  accelerationRisk,
  amtExposure,
  equityNpv,
  equityNpvFromTerms,
  impliedFourOhNineA,
  valuationBasisGap,
  monthlyVesting,
  validateVestingSchedule,
  vestedFractionAt,
  vestingByYear,
} from "./equity";
import {
  BACKLOADED_4Y as BACKLOADED,
  INCOMPLETE_TRANCHES,
  MONTHLY_WITH_CLIFF,
  QUARTERLY_4Y,
  STANDARD_4Y as STANDARD,
} from "./fixtures";
import { DEFAULT_SCENARIOS } from "./types";

describe("preferred vs 409A — the gap is the product", () => {
  it("states the discount and what the headline overstates", () => {
    const r = valuationBasisGap({
      preferredPricePerShare: money(20),
      fourOhNineAPerShare: money(15),
      units: 10_000,
    });
    expect(r.value.discountFraction).toBeCloseTo(0.25, 10);
    expect(r.value.withinTypicalBand).toBe(true);
    expect(toUnits(r.value.valueAtPreferred)).toBe(200_000);
    expect(toUnits(r.value.valueAt409A)).toBe(150_000);
    // The number a candidate would have believed, minus the defensible one.
    expect(toUnits(r.value.headlineOverstatement)).toBe(50_000);
    expect(r.assumptions.map((a) => a.key)).toContain("409a_price_per_share");
  });

  it("flags a discount outside the usual band", () => {
    const tiny = valuationBasisGap({ preferredPricePerShare: money(20), fourOhNineAPerShare: money(19.5), units: 1 });
    expect(tiny.value.withinTypicalBand).toBe(false);
    expect(tiny.caveats.length).toBeGreaterThan(0);

    const deep = valuationBasisGap({ preferredPricePerShare: money(20), fourOhNineAPerShare: money(6), units: 1 });
    expect(deep.value.discountFraction).toBeCloseTo(0.7, 10);
    expect(deep.value.withinTypicalBand).toBe(false);
  });

  it("flags a 409A above the preferred price as a data problem, not a bargain", () => {
    const r = valuationBasisGap({ preferredPricePerShare: money(10), fourOhNineAPerShare: money(12), units: 1 });
    expect(r.value.discountFraction).toBeLessThan(0);
    expect(r.caveats.join(" ")).toContain("ABOVE");
  });

  it("labels an implied 409A as an illustration, never as a value", () => {
    const r = impliedFourOhNineA(money(20));
    expect(toUnits(r.value)).toBe(15);
    expect(r.caveats.join(" ")).toContain("ILLUSTRATION");
    expect(TYPICAL_409A_DISCOUNT.min).toBeLessThan(TYPICAL_409A_DISCOUNT.max);
  });

  it("refuses a non-positive preferred price rather than dividing by zero", () => {
    expect(() =>
      valuationBasisGap({ preferredPricePerShare: money(0), fourOhNineAPerShare: money(1), units: 1 }),
    ).toThrow(RangeError);
  });
});

describe("vesting schedules", () => {
  it("rejects a schedule whose tranches do not release the whole grant", () => {
    // 0.25 + 0.65 = 0.90. A tenth of the grant would vest nowhere at all.
    expect(() => validateVestingSchedule(INCOMPLETE_TRANCHES)).toThrow(/sum to/);
    expect(() => monthlyVesting(INCOMPLETE_TRANCHES)).toThrow(RangeError);
    expect(() => vestingByYear(INCOMPLETE_TRANCHES, 4)).toThrow(RangeError);
  });

  it("accepts every well-formed schedule and confirms the fractions sum to one", () => {
    for (const v of [STANDARD, BACKLOADED, QUARTERLY_4Y, MONTHLY_WITH_CLIFF]) {
      expect(() => validateVestingSchedule(v)).not.toThrow();
      const total = v.tranches.reduce((a, t) => a + t.fractionOfGrant, 0);
      expect(Math.abs(total - 1)).toBeLessThanOrEqual(VESTING_FRACTION_TOLERANCE);
      const monthly = monthlyVesting(v);
      expect(monthly.value).toHaveLength(v.totalMonths);
      expect(monthly.value.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    }
  });

  it("rejects structurally impossible schedules", () => {
    expect(() => validateVestingSchedule({ ...STANDARD, tranches: [] })).toThrow(RangeError);
    expect(() => validateVestingSchedule({ ...STANDARD, cliffMonths: 60 })).toThrow(RangeError);
    expect(() =>
      validateVestingSchedule({
        ...STANDARD,
        tranches: [{ startMonth: 12, endMonth: 96, cadence: "monthly", fractionOfGrant: 1 }],
      }),
    ).toThrow(/past totalMonths/);
    expect(() =>
      validateVestingSchedule({
        ...STANDARD,
        tranches: [{ startMonth: 24, endMonth: 12, cadence: "monthly", fractionOfGrant: 1 }],
      }),
    ).toThrow(/ends before it starts/);
  });

  it("vests nothing before the cliff and the whole cliff tranche on it", () => {
    expect(vestedFractionAt(STANDARD, 11).value).toBe(0);
    expect(vestedFractionAt(STANDARD, 12).value).toBeCloseTo(0.25, 9);
    expect(vestedFractionAt(STANDARD, 24).value).toBeCloseTo(0.5, 9);
    expect(vestedFractionAt(STANDARD, 60).value).toBeCloseTo(1, 9);
    expect(vestedFractionAt(STANDARD, 6).caveats.join(" ")).toContain("forfeits");
  });

  it("defers pre-cliff accrual to the cliff month instead of dropping it", () => {
    // A cliff DELAYS vesting; it does not cancel it. Months 1-11 accrue nothing
    // visible, and the whole first year lands at month 12.
    const monthly = monthlyVesting(MONTHLY_WITH_CLIFF).value;
    for (let i = 0; i < 11; i++) expect(monthly[i]).toBe(0);
    expect(monthly[11]).toBeCloseTo(12 / 48, 9);
    expect(monthly.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(monthlyVesting(MONTHLY_WITH_CLIFF).caveats.join(" ")).toContain("cliff");
  });

  it("spreads a standard grant evenly across four years", () => {
    const s = vestingByYear(STANDARD, 4).value;
    expect(s.map((x) => Number(x.toFixed(6)))).toEqual([0.25, 0.25, 0.25, 0.25]);
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });

  it("expands a quarterly cadence to four releases a year", () => {
    const monthly = monthlyVesting(QUARTERLY_4Y).value;
    expect(monthly[14]).toBeCloseTo(0.75 / 12, 9); // month 15
    expect(monthly[15]).toBe(0); // month 16 — nothing between quarters
    expect(vestingByYear(QUARTERLY_4Y, 4).value.map((x) => Number(x.toFixed(6)))).toEqual([
      0.25, 0.25, 0.25, 0.25,
    ]);
  });

  it("computes a real backloaded curve and names it", () => {
    const r = vestingByYear(BACKLOADED, 4);
    expect([...r.value]).toEqual([0.05, 0.15, 0.4, 0.4]);
    expect(r.caveats.join(" ")).toContain("Backloaded: 40%");
    // Discrete tranches, so nothing vests between the annual releases.
    expect(vestedFractionAt(BACKLOADED, 18).value).toBeCloseTo(0.05, 9);
    expect(vestedFractionAt(BACKLOADED, 24).value).toBeCloseTo(0.2, 9);
    expect(vestedFractionAt(BACKLOADED, 36).value).toBeCloseTo(0.6, 9);
  });

  it("does not call an even schedule backloaded", () => {
    expect(vestingByYear(STANDARD, 4).caveats.join(" ")).not.toContain("Backloaded");
  });

  it("ranks acceleration terms, treating silence as the worst case", () => {
    expect(accelerationRisk({ ...STANDARD, acceleration: "single_trigger" }).value.severity).toBe("low");
    expect(accelerationRisk({ ...STANDARD, acceleration: "double_trigger" }).value.severity).toBe("medium");
    expect(accelerationRisk({ ...STANDARD, acceleration: "none" }).value.severity).toBe("high");
    expect(accelerationRisk({ ...STANDARD, acceleration: "unknown" }).value.severity).toBe("high");
    expect(accelerationRisk({ ...STANDARD, acceleration: "unknown" }).value.statement).toContain("until the plan document");
  });
});

describe("AMT on an ISO exercise", () => {
  const common = {
    unitsExercised: 20_000,
    strikePerUnit: money(2),
    fourOhNineAPerShare: money(12),
    otherAmtIncome: money(250_000),
    regularTaxEstimate: money(58_000),
    filingStatus: "single" as const,
  };

  it("prices the bargain element and the incremental tax", () => {
    const r = amtExposure({ instrument: "ISO", ...common });
    expect(r.value.applies).toBe(true);
    // (12 - 2) x 20,000 = 200,000
    expect(toUnits(r.value.bargainElement)).toBe(200_000);
    expect(toUnits(r.value.amtIncome)).toBe(450_000);
    // AMTI 450,000 is below the 500,000 phaseout threshold, so the exemption is intact.
    expect(toUnits(r.value.exemptionAfterPhaseout)).toBe(AMT_2026.exemption.single);
    // Taxable 359,900: 244,500 @ 26% + 115,400 @ 28% = 63,570 + 32,312 = 95,882
    expect(toUnits(r.value.tentativeMinimumTax)).toBeCloseTo(95_882, 4);
    expect(toUnits(r.value.incrementalAmt)).toBeCloseTo(37_882, 4);
    expect(r.caveats.join(" ")).toContain("not tax advice");
  });

  it("phases the exemption out above the threshold", () => {
    const r = amtExposure({ instrument: "ISO", ...common, otherAmtIncome: money(600_000) });
    // AMTI 800,000; phaseout (800,000 - 500,000) x 50% = 150,000 > the 90,100 exemption.
    expect(toUnits(r.value.exemptionAfterPhaseout)).toBe(0);
  });

  it("raises no AMT preference on RSUs or NSOs, and explains why", () => {
    const rsu = amtExposure({ instrument: "RSU", ...common });
    expect(rsu.value.applies).toBe(false);
    expect(rsu.value.incrementalAmt.micros).toBe(0n);
    expect(rsu.caveats.join(" ")).toContain("ordinary income as they vest");

    const nso = amtExposure({ instrument: "NSO", ...common });
    expect(nso.value.applies).toBe(false);
    expect(nso.caveats.join(" ")).toContain("ORDINARY INCOME at exercise");
    // The spread is still reported; it is simply taxed under a different regime.
    expect(toUnits(nso.value.bargainElement)).toBe(200_000);
  });

  it("never reports a negative bargain element on an underwater option", () => {
    const r = amtExposure({ instrument: "ISO", ...common, fourOhNineAPerShare: money(1) });
    expect(r.value.bargainElement.micros).toBe(0n);
  });
});

describe("four-year NPV", () => {
  const base = {
    units: 10_000,
    basisPerUnit: money(10),
    strikePerUnit: null,
    instrument: "RSU" as const,
    vesting: STANDARD,
    years: 4,
    annualDilution: 0.15,
    discountRate: 0.25,
  };

  it("orders bear < base < bull and carries every assumption", () => {
    const r = equityNpv(base);
    expect(r.value.bear.micros).toBeLessThan(r.value.base.micros);
    expect(r.value.base.micros).toBeLessThan(r.value.bull.micros);
    const keys = r.assumptions.map((a) => a.key);
    for (const k of ["basis_per_unit", "annual_dilution", "discount_rate", "horizon_years", "scenario_base"]) {
      expect(keys).toContain(k);
    }
    expect(r.value.totalVestedFraction).toBeCloseTo(1, 10);
  });

  it("is strictly reduced by more dilution and by a higher discount rate", () => {
    const plain = equityNpv(base).value.base.micros;
    expect(equityNpv({ ...base, annualDilution: 0.3 }).value.base.micros).toBeLessThan(plain);
    expect(equityNpv({ ...base, discountRate: 0.5 }).value.base.micros).toBeLessThan(plain);
  });

  it("values an option on the spread, and zero when it is underwater", () => {
    const rsu = equityNpv(base).value.base.micros;
    const iso = equityNpv({ ...base, instrument: "ISO", strikePerUnit: money(4) }).value.base.micros;
    expect(iso).toBeLessThan(rsu);

    const underwater = equityNpv({
      ...base,
      instrument: "ISO",
      strikePerUnit: money(50),
      scenarios: { ...DEFAULT_SCENARIOS, bull: { annualGrowth: 0.1, survivalProbability: 1 } },
    });
    expect(underwater.value.bull.micros).toBe(0n);
  });

  it("moves value later under a backloaded schedule", () => {
    const flat = equityNpv(base);
    const back = equityNpv({ ...base, vesting: BACKLOADED });
    expect(back.value.detail.base.perYear[0]!.micros).toBeLessThan(flat.value.detail.base.perYear[0]!.micros);
    expect(back.caveats.join(" ")).toContain("Backloaded");
  });

  it("says out loud when the horizon does not cover the grant", () => {
    const r = equityNpv({ ...base, years: 2 });
    expect(r.value.totalVestedFraction).toBeCloseTo(0.5, 10);
    expect(r.caveats.join(" ")).toContain("50% of the grant vests inside");
  });

  it("rejects impossible inputs rather than returning a plausible number", () => {
    expect(() => equityNpv({ ...base, annualDilution: 1 })).toThrow(RangeError);
    expect(() => equityNpv({ ...base, units: -1 })).toThrow(RangeError);
    expect(() => equityNpv({ ...base, discountRate: -2 })).toThrow(RangeError);
  });
});

describe("equityNpvFromTerms refuses what it cannot value", () => {
  it("returns equity_value_unknown for a preferred-price quote", () => {
    const r = equityNpvFromTerms(makeEquity({ quotedValue: money(600_000), quotedBasis: "preferred_price" }));
    expect(r.state).toBe("equity_value_unknown");
    if (r.state === "equity_value_unknown") expect(r.reason).toContain("Obtain the 409A");
  });

  it("computes from a 409A quote", () => {
    const r = equityNpvFromTerms(makeEquity({ quotedValue: money(120_000), quotedBasis: "409a" }));
    expect(r.state).toBe("computed");
    if (r.state === "computed") expect(r.result.value.base.micros).toBeGreaterThan(0n);
  });

  it("computes from a caller-supplied 409A even when the letter quoted preferred", () => {
    const r = equityNpvFromTerms(
      makeEquity({ quotedValue: money(600_000), quotedBasis: "preferred_price" }),
      { fourOhNineAPerShare: money(9) },
    );
    expect(r.state).toBe("computed");
  });

  it("returns equity_value_unknown for missing units, vesting, or instrument", () => {
    expect(equityNpvFromTerms(makeEquity({ units: null })).state).toBe("equity_value_unknown");
    expect(equityNpvFromTerms(makeEquity({ vesting: null })).state).toBe("equity_value_unknown");
    expect(equityNpvFromTerms(makeEquity({ vesting: INCOMPLETE_TRANCHES })).state).toBe("equity_value_unknown");
    expect(equityNpvFromTerms(makeEquity({ instrument: "none" })).state).toBe("equity_value_unknown");
  });
});
