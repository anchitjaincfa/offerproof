import { describe, expect, it } from "vitest";
import { divideBy, money, scale, toUnits } from "@/domain/money/money";
import { perCount, timesCount } from "./count";

describe("timesCount", () => {
  it("multiplies exactly at counts where scale now refuses to operate", () => {
    // scale() rejects a factor above 9,000 — a 40,000-unit grant is ordinary.
    expect(() => scale(money(12), 40_000)).toThrow(RangeError);
    expect(toUnits(timesCount(money(12), 40_000))).toBe(480_000);
    expect(timesCount(money(0.000001), 1_000_000).micros).toBe(money(1).micros);
  });

  it("agrees with scale wherever scale is still legal", () => {
    for (const count of [0, 1, 7, 250, 8_999]) {
      for (const price of [12, 0.37, 1_234.56]) {
        expect(timesCount(money(price), count).micros).toBe(scale(money(price), count).micros);
      }
    }
  });

  it("handles a fractional count through the rate path", () => {
    expect(toUnits(timesCount(money(12), 2_500.5))).toBe(30_006);
    expect(toUnits(timesCount(money(10), 0.05))).toBe(0.5);
  });

  it("keeps signs symmetric", () => {
    expect(timesCount(money(-12), 40_000).micros).toBe(-timesCount(money(12), 40_000).micros);
    expect(timesCount(money(12), -40_000).micros).toBe(-timesCount(money(12), 40_000).micros);
  });

  it("rejects a non-finite or out-of-range count", () => {
    expect(() => timesCount(money(1), Number.NaN)).toThrow(RangeError);
    expect(() => timesCount(money(1), 1e300)).toThrow(RangeError);
  });
});

describe("perCount", () => {
  it("divides a grant value across its units exactly", () => {
    expect(perCount(money(480_000), 40_000).micros).toBe(money(12).micros);
    expect(perCount(money(120_000), 10_000).micros).toBe(money(12).micros);
  });

  it("round-trips against timesCount", () => {
    for (const units of [1, 1_000, 10_000, 250_000]) {
      const total = timesCount(money(12.5), units);
      expect(perCount(total, units).micros).toBe(money(12.5).micros);
    }
  });

  it("agrees with divideBy wherever divideBy is still exact", () => {
    for (const count of [2, 4, 8, 100]) {
      expect(perCount(money(1_000), count).micros).toBe(divideBy(money(1_000), count).micros);
    }
  });

  it("keeps signs symmetric and rejects a zero divisor", () => {
    expect(perCount(money(-100), 4).micros).toBe(-perCount(money(100), 4).micros);
    expect(perCount(money(100), -4).micros).toBe(-perCount(money(100), 4).micros);
    expect(() => perCount(money(100), 0)).toThrow(RangeError);
  });
});
