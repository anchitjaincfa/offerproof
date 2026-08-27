import type { CurrencyCode, Money } from "./money";

/**
 * MONEY ON THE WIRE.
 *
 * `Money.micros` is a bigint, and `JSON.stringify` THROWS on bigint. Every layer
 * that crosses a boundary — API routes, job payloads, DB JSON columns, RSC props —
 * must use this single representation, or each layer invents its own (number,
 * string, decimal) and the mismatch surfaces as silently wrong money.
 */
export interface MoneyWireV1 {
  readonly v: 1;
  /** Decimal string of the integer micro count, e.g. "190000000000". */
  readonly micros: string;
  readonly currency: CurrencyCode;
}

export function encodeMoney(m: Money): MoneyWireV1 {
  return { v: 1, micros: m.micros.toString(), currency: m.currency };
}

export function decodeMoney(w: unknown): Money {
  if (typeof w !== "object" || w === null) throw new TypeError("decodeMoney: not an object");
  const o = w as Record<string, unknown>;
  if (o.v !== 1) throw new TypeError(`decodeMoney: unsupported wire version ${String(o.v)}`);
  if (typeof o.micros !== "string" || !/^-?\d+$/.test(o.micros)) {
    throw new TypeError(`decodeMoney: micros must be an integer string, got ${String(o.micros)}`);
  }
  if (o.currency !== "USD") throw new TypeError(`decodeMoney: unsupported currency ${String(o.currency)}`);
  return { micros: BigInt(o.micros), currency: o.currency as CurrencyCode };
}

export function isMoneyWire(x: unknown): x is MoneyWireV1 {
  try { decodeMoney(x); return true; } catch { return false; }
}

/** Deep-encode any structure containing Money before JSON.stringify. */
export function encodeDeep<T>(value: T): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(encodeDeep);
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    if (typeof o.micros === "bigint" && typeof o.currency === "string") {
      return encodeMoney(value as unknown as Money);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) out[k] = encodeDeep(v);
    return out;
  }
  return value;
}
