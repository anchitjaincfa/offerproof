import { MICROS_PER_UNIT, type CurrencyCode, type Money } from "@/contracts/money";

export const ZERO: Money = { micros: 0n, currency: "USD" };

export function money(units: number, currency: CurrencyCode = "USD"): Money {
  if (!Number.isFinite(units)) throw new RangeError("money(): non-finite input");
  // Round at the micro boundary once, deliberately, rather than letting float
  // error accumulate through later arithmetic.
  return { micros: BigInt(Math.round(units * Number(MICROS_PER_UNIT))), currency };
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

/** Multiply by a real scalar with a single rounding step at the micro boundary. */
export function scale(a: Money, factor: number): Money {
  if (!Number.isFinite(factor)) throw new RangeError("scale(): non-finite factor");
  const SCALE = 1_000_000_000_000n;
  const f = BigInt(Math.round(factor * Number(SCALE)));
  const product = a.micros * f;
  // Round half away from zero rather than truncating toward zero, so that
  // scale(x, 0.5) and scale(-x, 0.5) are symmetric.
  const half = SCALE / 2n;
  const rounded =
    product >= 0n ? (product + half) / SCALE : -((-product + half) / SCALE);
  return { micros: rounded, currency: a.currency };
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

export function cmp(a: Money, b: Money): -1 | 0 | 1 {
  sameCurrency(a, b);
  return a.micros < b.micros ? -1 : a.micros > b.micros ? 1 : 0;
}

/** Clamp to zero. Used wherever a negative gap must not become a negative ask. */
export function atLeastZero(a: Money): Money {
  return a.micros < 0n ? { micros: 0n, currency: a.currency } : a;
}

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

/**
 * Divide by a real divisor directly.
 *
 * The opening improvement is `gap / lambda`. Computing it as `gap * (1/lambda)`
 * rounds the reciprocal first and leaks that error into the ask, so lambda math
 * must use this, never `scale(gap, 1/lambda)`.
 */
export function divideBy(a: Money, divisor: number): Money {
  if (!Number.isFinite(divisor) || divisor === 0) {
    throw new RangeError("divideBy(): divisor must be finite and non-zero");
  }
  const SCALE = 1_000_000_000_000n;
  const d = BigInt(Math.round(divisor * Number(SCALE)));
  if (d === 0n) throw new RangeError("divideBy(): divisor underflowed to zero");
  const numerator = a.micros * SCALE;
  const half = d < 0n ? -d / 2n : d / 2n;
  const rounded =
    numerator >= 0n ? (numerator + half) / d : -((-numerator + half) / (d < 0n ? -d : d));
  return { micros: rounded, currency: a.currency };
}
