import { describe, it, expect } from "vitest";
import {
  ZERO, money, moneyFromDecimal, fromMicros, add, sub, scale, divideBy,
  max, min, atLeastZero, cmp, sum, toUnits, formatUSD,
} from "./money";
import { encodeMoney, decodeMoney, encodeDeep } from "@/contracts/wire";

describe("money", () => {
  it("holds exact integer micros, not floats", () => {
    expect(money(190_000).micros).toBe(190_000_000_000n);
    expect(money(0.1).micros).toBe(100_000n);
  });

  it("adds without float drift", () => {
    let acc = ZERO;
    for (let i = 0; i < 3; i++) acc = add(acc, money(0.1));
    expect(acc.micros).toBe(money(0.3).micros);
  });

  it("subtracts into negatives and clamps only when asked", () => {
    const gap = sub(money(205_000), money(222_600));
    expect(gap.micros < 0n).toBe(true);
    expect(atLeastZero(gap).micros).toBe(0n);
  });

  it("uses ONE signed rounding rule: half away from zero", () => {
    // Math.round sends negative ties toward +Infinity, which would make
    // money(-0.0000005) round to 0 while money(0.0000005) rounds to 1.
    expect(money(0.0000005).micros).toBe(1n);
    expect(money(-0.0000005).micros).toBe(-1n);
    expect(scale(money(100), 0.5).micros).toBe(money(50).micros);
    expect(scale(money(-100), 0.5).micros).toBe(money(-50).micros);
  });

  it("divides negative by negative to a POSITIVE result", () => {
    // Regression: the first implementation always re-applied a minus sign for a
    // negative numerator, so -1/-2 came back -1 instead of +1.
    expect(divideBy(fromMicros(-1n), -2).micros).toBe(1n);
    expect(divideBy(fromMicros(-3n), -2).micros).toBe(2n);
    expect(divideBy(money(-100), -4).micros).toBe(money(25).micros);
    expect(divideBy(money(100), -4).micros).toBe(money(-25).micros);
    expect(divideBy(money(-100), 4).micros).toBe(money(-25).micros);
  });

  it("divides by the lambda values the policy uses, without reciprocal drift", () => {
    const gap = money(15_000);
    expect(toUnits(divideBy(gap, 0.5))).toBeCloseTo(30_000, 6);
    expect(toUnits(divideBy(gap, 0.35))).toBeCloseTo(42_857.142857, 5);
    expect(toUnits(divideBy(gap, 0.65))).toBeCloseTo(23_076.923077, 5);
  });

  it("stays exact for a repeating divisor", () => {
    // scale(x, 1/3) quantizes the factor first; divideBy(x, 3) does not.
    const big = fromMicros(1_000_000_000_000_000_000n);
    expect(divideBy(big, 3).micros).toBe(333_333_333_333_333_333n);
  });

  it("parses decimal strings exactly, never crossing a float", () => {
    expect(moneyFromDecimal("190000").micros).toBe(190_000_000_000n);
    expect(moneyFromDecimal("190000.50").micros).toBe(190_000_500_000n);
    expect(moneyFromDecimal("-0.000001").micros).toBe(-1n);
    expect(moneyFromDecimal("0.0000005").micros).toBe(1n);
    expect(() => moneyFromDecimal("nope")).toThrow(/decimal/);
  });

  it("refuses number input beyond exact float coverage", () => {
    expect(() => money(9_007_199_255)).toThrow(/exact float range/);
    expect(moneyFromDecimal("9007199254.740992").micros).toBe(9_007_199_254_740_992n);
  });

  it("refuses non-finite input and a zero divisor", () => {
    expect(() => money(Number.POSITIVE_INFINITY)).toThrow(/non-finite/);
    expect(() => divideBy(money(1), 0)).toThrow(/non-zero/);
  });

  it("orders, compares and sums", () => {
    expect(cmp(money(1), money(2))).toBe(-1);
    expect(max(money(1), money(2)).micros).toBe(money(2).micros);
    expect(min(money(1), money(2)).micros).toBe(money(1).micros);
    expect(sum([money(1), money(2), money(3)]).micros).toBe(money(6).micros);
    expect(sum([]).micros).toBe(0n);
  });

  it("refuses to mix currencies", () => {
    expect(() => add(money(1), { micros: 1n, currency: "EUR" as never })).toThrow(/currency/);
  });

  it("formats for display without changing the value", () => {
    expect(formatUSD(money(220_000))).toBe("$220,000");
    expect(formatUSD(money(220_000), { compact: true })).toBe("$220K");
    expect(formatUSD(money(22_500), { compact: true })).toBe("$22.5K");
  });
});

describe("money on the wire", () => {
  it("round-trips through the V1 wire format", () => {
    const m = money(190_000);
    expect(decodeMoney(encodeMoney(m)).micros).toBe(m.micros);
  });

  it("survives JSON.stringify, which throws on a raw bigint", () => {
    expect(() => JSON.stringify({ amount: money(100) })).toThrow(TypeError);
    const json = JSON.stringify(encodeDeep({ amount: money(100), nested: [money(5)] }));
    const back = JSON.parse(json);
    expect(decodeMoney(back.amount).micros).toBe(money(100).micros);
    expect(decodeMoney(back.nested[0]).micros).toBe(money(5).micros);
  });

  it("rejects malformed or unsupported wire values", () => {
    expect(() => decodeMoney(null)).toThrow(/not an object/);
    expect(() => decodeMoney({ v: 2, micros: "1", currency: "USD" })).toThrow(/wire version/);
    expect(() => decodeMoney({ v: 1, micros: 1, currency: "USD" })).toThrow(/integer string/);
    expect(() => decodeMoney({ v: 1, micros: "1.5", currency: "USD" })).toThrow(/integer string/);
    expect(() => decodeMoney({ v: 1, micros: "1", currency: "EUR" })).toThrow(/currency/);
  });
});
