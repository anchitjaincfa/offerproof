import { MICROS_PER_UNIT, type CurrencyCode, type Money } from "@/contracts/money";

export const ZERO: Money = { micros: 0n, currency: "USD" };

/** Exact micro coverage of the Number path ends near $9.007B (2^53 micros). */
const MAX_SAFE_UNITS = 9_007_199_254;

/**
 * Convenience constructor from a JS number.
 *
 * Bounded deliberately: above ~$9.007B a float can no longer represent distinct
 * micro values, so two different literals collapse to the same Number before we
 * ever see them. For document/form/DB input use `moneyFromDecimal` instead — it
 * never crosses a float.
 */
export function money(units: number, currency: CurrencyCode = "USD"): Money {
  if (!Number.isFinite(units)) throw new RangeError("money(): non-finite input");
  if (Math.abs(units) > MAX_SAFE_UNITS) {
    throw new RangeError(`money(): ${units} exceeds exact float range; use moneyFromDecimal`);
  }
  return { micros: roundHalfAwayFromZero(units * Number(MICROS_PER_UNIT)), currency };
}

/** One signed rounding rule everywhere: half away from zero. Math.round is not that. */
function roundHalfAwayFromZero(x: number): bigint {
  return BigInt(x >= 0 ? Math.round(x) : -Math.round(-x));
}

/**
 * Exact parse from a decimal STRING — the only constructor safe for money that
 * came from a document, a form, an API, or the database.
 */
export function moneyFromDecimal(s: string, currency: CurrencyCode = "USD"): Money {
  const m = /^\s*(-)?(\d+)(?:\.(\d+))?\s*$/.exec(s);
  if (!m) throw new TypeError(`moneyFromDecimal(): not a decimal number: ${s}`);
  const [, sign, whole, frac = ""] = m;
  const micros = 6;
  const truncated = frac.slice(0, micros).padEnd(micros, "0");
  // Round half away from zero on the first discarded digit.
  const nextDigit = frac.charCodeAt(micros) - 48;
  let value = BigInt(whole) * MICROS_PER_UNIT + BigInt(truncated);
  if (nextDigit >= 5) value += 1n;
  return { micros: sign ? -value : value, currency };
}

export function fromMicros(micros: bigint, currency: CurrencyCode = "USD"): Money {
  return { micros, currency };
}

function sameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new TypeError(`currency mismatch: ${a.currency} vs ${b.currency}`);
  }
}

export function add(a: Money, b: Money): Money {
  sameCurrency(a, b);
  return { micros: a.micros + b.micros, currency: a.currency };
}

export function sub(a: Money, b: Money): Money {
  sameCurrency(a, b);
  return { micros: a.micros - b.micros, currency: a.currency };
}

const SCALAR_PRECISION = 1_000_000_000_000n; // 1e12

/**
 * Exact signed integer division, rounding half away from zero.
 * `d` must be POSITIVE — every caller normalizes the sign first, which is what
 * the previous implementation got wrong for a negative ÷ negative.
 */
function roundDivide(n: bigint, d: bigint): bigint {
  if (d <= 0n) throw new RangeError("roundDivide(): denominator must be positive");
  const half = d / 2n;
  return n >= 0n ? (n + half) / d : -((-n + half) / d);
}

/**
 * Multiply by a real scalar.
 *
 * The scalar is quantized to 1e12 first, so this is exact only for factors
 * representable at that precision (our lambdas, percentages and rates all are).
 * It is NOT a general rational multiply — for repeating factors like 1/3 use
 * `divideBy(x, 3)`, which divides directly and stays exact.
 */
export function scale(a: Money, factor: number): Money {
  if (!Number.isFinite(factor)) throw new RangeError("scale(): non-finite factor");
  if (Math.abs(factor) > 9_000) throw new RangeError("scale(): factor magnitude too large to quantize");
  const f = roundHalfAwayFromZero(factor * Number(SCALAR_PRECISION));
  const negative = f < 0n;
  const product = a.micros * (negative ? -f : f);
  const magnitude = roundDivide(product < 0n ? -product : product, SCALAR_PRECISION);
  const sign = (a.micros < 0n) !== negative ? -1n : 1n;
  return { micros: sign * magnitude, currency: a.currency };
}

/**
 * Divide by a real divisor DIRECTLY.
 *
 * The opening improvement is `gap / lambda`. Computing it as `gap * (1/lambda)`
 * rounds the reciprocal first and leaks that error into the ask, so lambda math
 * must use this and never `scale(gap, 1/lambda)`.
 */
export function divideBy(a: Money, divisor: number): Money {
  if (!Number.isFinite(divisor) || divisor === 0) {
    throw new RangeError("divideBy(): divisor must be finite and non-zero");
  }
  const negative = divisor < 0;
  const d = roundHalfAwayFromZero(Math.abs(divisor) * Number(SCALAR_PRECISION));
  if (d === 0n) throw new RangeError("divideBy(): divisor underflowed to zero");
  const magnitude = roundDivide(
    (a.micros < 0n ? -a.micros : a.micros) * SCALAR_PRECISION,
    d,
  );
  const sign = (a.micros < 0n) !== negative ? -1n : 1n;
  return { micros: sign * magnitude, currency: a.currency };
}

export function max(a: Money, b: Money): Money {
  sameCurrency(a, b);
  return a.micros >= b.micros ? a : b;
}

export function min(a: Money, b: Money): Money {
  sameCurrency(a, b);
  return a.micros <= b.micros ? a : b;
}

export function isNegative(a: Money): boolean {
  return a.micros < 0n;
}

export function isZero(a: Money): boolean {
  return a.micros === 0n;
}

export function cmp(a: Money, b: Money): -1 | 0 | 1 {
  sameCurrency(a, b);
  return a.micros < b.micros ? -1 : a.micros > b.micros ? 1 : 0;
}

/** Clamp to zero — wherever a negative gap must not become a negative ask. */
export function atLeastZero(a: Money): Money {
  return a.micros < 0n ? { micros: 0n, currency: a.currency } : a;
}

export function sum(items: readonly Money[], currency: CurrencyCode = "USD"): Money {
  return items.reduce<Money>((acc, m) => add(acc, m), { micros: 0n, currency });
}

/** PRESENTATION ONLY. Never feed the result back into a calculation. */
export function toUnits(a: Money): number {
  return Number(a.micros) / Number(MICROS_PER_UNIT);
}

export function formatUSD(a: Money, opts: { compact?: boolean } = {}): string {
  const units = toUnits(a);
  if (opts.compact && Math.abs(units) >= 1000) {
    const k = units / 1000;
    const s = Math.abs(k) >= 100 || Number.isInteger(k) ? k.toFixed(0) : k.toFixed(1);
    return `$${s}K`;
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: a.currency,
    maximumFractionDigits: 0,
  }).format(units);
}
