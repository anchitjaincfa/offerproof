import { describe, it, expect } from "vitest";
import {
  ZERO, money, add, sub, scale, divideBy, max, min, atLeastZero, cmp, toUnits, formatUSD,
} from "./money";

describe("money", () => {
  it("holds exact integer micros, not floats", () => {
    expect(money(190_000).micros).toBe(190_000_000_000n);
    expect(money(0.1).micros).toBe(100_000n);
  });

  it("adds without float drift across many operations", () => {
    // 0.1 + 0.2 !== 0.3 in floats. It must here.
    let acc = ZERO;
    for (let i = 0; i < 3; i++) acc = add(acc, money(0.1));
    expect(acc.micros).toBe(money(0.3).micros);
  });

  it("subtracts into negatives and clamps only when asked", () => {
    const gap = sub(money(205_000), money(222_600));
    expect(gap.micros < 0n).toBe(true);
    expect(atLeastZero(gap).micros).toBe(0n);
  });

  it("scales symmetrically around zero", () => {
    expect(scale(money(100), 0.5).micros).toBe(money(50).micros);
    expect(scale(money(-100), 0.5).micros).toBe(money(-50).micros);
  });

  it("divides by the lambda values the policy actually uses, without reciprocal drift", () => {
    // The opening improvement is gap / lambda. Going through a reciprocal
    // (gap * (1/0.35)) rounds first and leaks ~$0.002 into a $43K ask.
    const gap = money(15_000);
    expect(toUnits(divideBy(gap, 0.5))).toBeCloseTo(30_000, 6);
    expect(toUnits(divideBy(gap, 0.35))).toBeCloseTo(42_857.142857, 5);
    expect(toUnits(divideBy(gap, 0.65))).toBeCloseTo(23_076.923077, 5);
  });

  it("division is exact where it can be", () => {
    expect(divideBy(money(100), 4).micros).toBe(money(25).micros);
    expect(divideBy(money(-100), 4).micros).toBe(money(-25).micros);
  });

  it("rejects a zero divisor rather than returning Infinity", () => {
    expect(() => divideBy(money(1), 0)).toThrow(/non-zero/);
  });

  it("orders and compares", () => {
    expect(cmp(money(1), money(2))).toBe(-1);
    expect(max(money(1), money(2)).micros).toBe(money(2).micros);
    expect(min(money(1), money(2)).micros).toBe(money(1).micros);
  });

  it("refuses to mix currencies", () => {
    const eur = { micros: 1n, currency: "USD" as const };
    expect(() => add(money(1), { ...eur, currency: "EUR" as never })).toThrow(/currency/);
  });

  it("formats for display without changing the underlying value", () => {
    expect(formatUSD(money(220_000))).toBe("$220,000");
    expect(formatUSD(money(220_000), { compact: true })).toBe("$220K");
    expect(formatUSD(money(22_500), { compact: true })).toBe("$22.5K");
  });
});
