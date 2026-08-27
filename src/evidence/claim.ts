import type { Money } from "@/contracts/money";
import type { MoneyWireV1 } from "@/contracts/wire";
import { decodeMoney, isMoneyWire } from "@/contracts/wire";
import type { ProvenanceClass } from "@/contracts/evidence";

/** A quoted span rendered into prose, pointing at the passage it came from. */
export interface Quote {
  readonly passageId: string;
  readonly text: string;
}

/**
 * A number as it appears in prose, bound to the calculation output that produced
 * it. The pair (calculationId, outputPath) is the ONLY way a number is allowed
 * into a delivered brief.
 */
export interface RenderedNumber {
  readonly rendered: string;
  readonly calculationId: string;
  /** Key into `Calculation.outputs`, e.g. "openingAnchorRecurring". */
  readonly outputPath: string;
}

/**
 * Money appears here in BOTH forms on purpose. A calculation record read back
 * out of a JSON column arrives as `MoneyWireV1`; the same record still in
 * memory is a `Money` with a bigint. Comparing a serialized amount against a
 * formatted one as strings is exactly the bug the wire contract exists to
 * prevent, so every consumer goes through `asMoney` and never touches the
 * representation.
 */
export type CalcValue = Money | MoneyWireV1 | number | string | boolean;

/** A named, replayable computation. Its outputs are what prose may cite. */
export interface Calculation {
  readonly id: string;
  readonly label: string;
  readonly policyVersion: string | null;
  readonly inputs: Readonly<Record<string, CalcValue>>;
  readonly outputs: Readonly<Record<string, CalcValue>>;
}

export type ClaimSection =
  | "verdict"
  | "employer_evidence"
  | "comp_evidence"
  | "ask"
  | "script"
  | "context";

/** One assertion in the assembled brief, carrying everything needed to audit it. */
export interface Claim {
  readonly id: string;
  readonly section: ClaimSection;
  readonly text: string;
  readonly materiality: "material" | "contextual";
  /** Passages that support this claim. A material claim with none is struck. */
  readonly passageIds: readonly string[];
  readonly quotes: readonly Quote[];
  readonly numbers: readonly RenderedNumber[];
  readonly provenance: ProvenanceClass;
}

/** In-memory Money (bigint micros), not the wire form. */
export function isMoney(v: unknown): v is Money {
  return (
    typeof v === "object" &&
    v !== null &&
    typeof (v as { micros?: unknown }).micros === "bigint" &&
    typeof (v as { currency?: unknown }).currency === "string"
  );
}

/**
 * Normalize either representation to in-memory Money, or null if the value is
 * not money at all. Decoding is the only sanctioned way to read a wire amount.
 */
export function asMoney(v: unknown): Money | null {
  if (isMoney(v)) return v;
  if (isMoneyWire(v)) return decodeMoney(v);
  return null;
}

/** Resolve an output key against a calculation's outputs. */
export function resolveOutputPath(
  outputs: Readonly<Record<string, CalcValue>>,
  path: string,
): { found: boolean; value?: CalcValue } {
  if (Object.prototype.hasOwnProperty.call(outputs, path)) {
    return { found: true, value: outputs[path] };
  }
  return { found: false };
}
