import { createHash } from "node:crypto";
import { encodeDeep } from "@/contracts/wire";

/**
 * The ONLY way a value becomes the contents of a jsonb column.
 *
 * `JSON.stringify` throws on a bigint, and every money value in this system is
 * a bigint microunit count. A column write that forgets to encode does not
 * degrade — it throws at runtime, inside a job, usually on the one engagement
 * with an unusual number in it.
 *
 * Worse is the version that does not throw: a stream that invents its own
 * representation (`Number(micros)`, a bare decimal string, a numeric column)
 * round-trips fine in isolation and produces silently wrong money the moment
 * another stream reads it. `encodeDeep` from the contracts is the single agreed
 * representation — `MoneyWireV1`, micros as a decimal string — so this wrapper
 * exists to make "did you encode it" a one-word question at every call site.
 */
export function toJsonColumn<T>(value: T): unknown {
  return encodeDeep(value);
}

/**
 * Deterministic JSON with sorted keys, for hashing.
 *
 * Two structurally identical inputs must produce the same bytes regardless of
 * key insertion order, or the step idempotency key changes for a step whose
 * inputs did not — which turns a retry into a duplicate execution.
 *
 * Encodes through the wire contract first, so a bigint hashes as its decimal
 * string rather than throwing.
 */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(encodeDeep(value)));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries) out[k] = sortKeys(v);
    return out;
  }
  if (value instanceof Date) return value.toISOString();
  return value;
}

/** SHA-256 over the canonical encoding. The input hash of a step. */
export function contentHash(value: unknown): string {
  return createHash("sha256").update(stableStringify(value), "utf8").digest("hex");
}
