import { describe, expect, it } from "vitest";

import { STANDARD_4Y_1Y_CLIFF } from "@/contracts/offer";

import { buildTranches, isBackloaded, isStandardFourYear, totalFraction } from "./vesting";

const BASE = {
  totalMonths: 48,
  cliffMonths: 12,
  cadence: "monthly" as const,
  cliffFraction: null,
  yearlyFractions: null,
};

describe("buildTranches", () => {
  it("reproduces the shared standard schedule for a 4-year, 1-year-cliff vest", () => {
    expect(isStandardFourYear(BASE)).toBe(true);
    expect(buildTranches(BASE).tranches).toEqual(STANDARD_4Y_1Y_CLIFF.tranches);
  });

  it("uses the stated cliff percentage over the time-proportional default", () => {
    const result = buildTranches({ ...BASE, cliffFraction: 0.4 });
    expect(result.tranches[0].fractionOfGrant).toBeCloseTo(0.4);
    expect(result.tranches[1].fractionOfGrant).toBeCloseTo(0.6);
  });

  it("emits a single tranche when there is no cliff", () => {
    const result = buildTranches({ ...BASE, cliffMonths: 0 });
    expect(result.tranches).toEqual([
      { startMonth: 1, endMonth: 48, cadence: "monthly", fractionOfGrant: 1 },
    ]);
  });

  it("carries the stated cadence through to the post-cliff tranche", () => {
    const result = buildTranches({ ...BASE, cadence: "quarterly" });
    expect(result.tranches[1].cadence).toBe("quarterly");
  });

  it("builds one annual tranche per year for an enumerated schedule", () => {
    const result = buildTranches({
      ...BASE,
      yearlyFractions: [0.1, 0.2, 0.3, 0.4],
    });
    expect(result.reason).toBeNull();
    expect(result.tranches).toHaveLength(4);
    expect(result.tranches.map((t) => t.startMonth)).toEqual([12, 24, 36, 48]);
    expect(totalFraction(result.tranches)).toBeCloseTo(1);
  });

  it("refuses a schedule whose percentages do not add up", () => {
    const result = buildTranches({ ...BASE, yearlyFractions: [0.1, 0.2, 0.3] });
    expect(result.tranches).toHaveLength(0);
    expect(result.reason).toMatch(/sum to 60%/i);
  });

  it("refuses to invent a schedule when the duration is unstated", () => {
    const result = buildTranches({ ...BASE, totalMonths: null });
    expect(result.tranches).toHaveLength(0);
    expect(result.reason).toMatch(/does not state how long/i);
  });

  it("treats a cliff at or beyond the term as a single cliff vest", () => {
    const result = buildTranches({ ...BASE, totalMonths: 12, cliffMonths: 12 });
    expect(result.tranches).toEqual([
      { startMonth: 12, endMonth: 12, cadence: "custom", fractionOfGrant: 1 },
    ]);
  });

  it("always produces fractions summing to one when it produces anything", () => {
    for (const input of [
      BASE,
      { ...BASE, cliffMonths: 0 },
      { ...BASE, cliffFraction: 0.4 },
      { ...BASE, totalMonths: 36, cliffMonths: 6 },
      { ...BASE, yearlyFractions: [0.25, 0.25, 0.25, 0.25] },
    ]) {
      const result = buildTranches(input);
      if (result.tranches.length === 0) continue;
      expect(totalFraction(result.tranches)).toBeCloseTo(1, 6);
    }
  });
});

describe("isBackloaded", () => {
  it("is false for the standard schedule", () => {
    expect(isBackloaded(48, STANDARD_4Y_1Y_CLIFF.tranches)).toBe(false);
  });

  it("is true for a 10/20/30/40 schedule", () => {
    const { tranches } = buildTranches({ ...BASE, yearlyFractions: [0.1, 0.2, 0.3, 0.4] });
    expect(isBackloaded(48, tranches)).toBe(true);
  });

  it("is false for an even annual schedule", () => {
    const { tranches } = buildTranches({ ...BASE, yearlyFractions: [0.25, 0.25, 0.25, 0.25] });
    expect(isBackloaded(48, tranches)).toBe(false);
  });

  it("is false when there is no schedule to judge", () => {
    expect(isBackloaded(48, [])).toBe(false);
  });
});
