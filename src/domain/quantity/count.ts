import type { Money } from "@/contracts/money";
import { divideBy, scale } from "@/domain/money/money";

/**
 * Money multiplied by a COUNT of things — equity units, shares, headcount.
 *
 * `scale` exists for rates: it quantizes its factor to 1e12 and refuses a
 * magnitude above 9,000, because beyond that the quantization is the error.
 * A unit count is not a rate. A 40,000-unit grant is an ordinary grant, and
 * `scale(pricePerUnit, 40_000)` now throws — correctly, because it is the wrong
 * tool. So counts multiply the micro integer directly, which is exact for any
 * count a grant can contain.
 *
 * A fractional part (a partial year of vesting, say) is under 1 in magnitude and
 * therefore always inside `scale`'s domain, where it rounds half away from zero
 * exactly like every other rounding step in the system.
 */
export function timesCount(m: Money, count: number): Money {
  if (!Number.isFinite(count)) throw new RangeError("timesCount(): non-finite count");
  if (!Number.isSafeInteger(Math.trunc(count))) {
    throw new RangeError("timesCount(): count exceeds the exact integer range");
  }
  const whole = Math.trunc(count);
  const fraction = count - whole;
  let micros = m.micros * BigInt(whole);
  if (fraction !== 0) micros += scale(m, fraction).micros;
  return { micros, currency: m.currency };
}

/** Exact signed division rounding half away from zero. `d` must be positive. */
function roundDivide(n: bigint, d: bigint): bigint {
  const half = d / 2n;
  return n >= 0n ? (n + half) / d : -((-n + half) / d);
}

/**
 * Money divided by a COUNT — a total grant value spread across its units.
 *
 * `divideBy` quantizes its divisor to 1e12, so a divisor above ~9,000 pushes
 * the quantized value past the exact float range and the divisor itself loses
 * precision. A whole count divides the micro integer directly instead, which is
 * exact for any count. Non-integer divisors fall through to `divideBy`.
 */
export function perCount(m: Money, count: number): Money {
  if (!Number.isFinite(count) || count === 0) {
    throw new RangeError("perCount(): count must be finite and non-zero");
  }
  if (!Number.isInteger(count)) return divideBy(m, count);
  const negative = count < 0;
  const d = BigInt(Math.abs(count));
  const magnitude = roundDivide(m.micros < 0n ? -m.micros : m.micros, d);
  const sign = (m.micros < 0n) !== negative ? -1n : 1n;
  return { micros: sign * magnitude, currency: m.currency };
}
