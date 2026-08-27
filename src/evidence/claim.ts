import type { Money } from "@/contracts/money";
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
  /** Dot path into `Calculation.outputs`, e.g. "anchor" or "component.delta". */
  readonly outputPath: string;
}

export type CalcValue = Money | number | string | boolean;

/** A named, replayable computation. Its outputs are what prose is allowed to cite. */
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

export function isMoney(v: unknown): v is Money {
  return (
    typeof v === "object" &&
    v !== null &&
    typeof (v as { micros?: unknown }).micros === "bigint" &&
    typeof (v as { currency?: unknown }).currency === "string"
  );
}

/** Resolve a dot path against a calculation's outputs. */
export function resolveOutputPath(
  outputs: Readonly<Record<string, CalcValue>>,
  path: string,
): { found: boolean; value?: CalcValue } {
  if (Object.prototype.hasOwnProperty.call(outputs, path)) {
    return { found: true, value: outputs[path] };
  }
  return { found: false };
}
