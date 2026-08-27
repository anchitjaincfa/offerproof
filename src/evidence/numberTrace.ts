import type { Passage } from "@/contracts/evidence";
import { formatUSD, toUnits } from "@/domain/money/money";
import type { CalcValue, Calculation, Claim } from "./claim";
import { asMoney, resolveOutputPath } from "./claim";

export type NumberTraceFailureReason =
  | "unknown_calculation"
  | "unknown_output_path"
  | "rendered_value_mismatch";

export interface NumberTraceFailure {
  readonly claimId: string;
  readonly rendered: string;
  readonly calculationId: string;
  readonly outputPath: string;
  readonly reason: NumberTraceFailureReason;
  readonly acceptedRenderings?: readonly string[];
}

export interface NumberTraceResult {
  readonly ok: boolean;
  readonly failures: readonly NumberTraceFailure[];
  /** Numeric tokens present in the prose that no calculation or passage explains. */
  readonly untraced: readonly string[];
}

const NUMERIC_TOKEN = /\$?-?\d[\d,]*(?:\.\d+)?%?/g;

/**
 * Dates are calendar facts, not quantities, so they are excised BEFORE the
 * numeric scan rather than allowed through it — an allowlist of "any one- or
 * two-digit number" would have let a fabricated quantity walk straight past.
 */
const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
const DATE_LIKE: readonly RegExp[] = [
  new RegExp(`\\b(?:${MONTHS})\\s+\\d{1,2},?\\s+(?:19|20)\\d{2}\\b`, "g"),
  new RegExp(`\\b(?:${MONTHS})\\s+\\d{1,2}\\b`, "g"),
  /\b(?:19|20)\d{2}-\d{2}-\d{2}\b/g,
  /\b(?:19|20)\d{2}\b/g,
  /\bQ[1-4]\b/g,
  /\bFY\s?(?:19|20)?\d{2}\b/g,
];

/**
 * Identifiers that merely LOOK numeric. An SEC form type, an item number and an
 * accession number are names, not quantities, and treating "10-Q" as the number
 * ten would strike every correctly-cited finding in the brief.
 */
const IDENTIFIER_LIKE: readonly RegExp[] = [
  /\b\d{10}-\d{2}-\d{6}\b/g,
  /\bItem\s+\d{1,2}\.\d{2}\b/gi,
  /\b\d{1,2}-[A-Z]{1,3}(?:\/A)?\b/g,
  /\bCIK\s*#?\s*\d{1,10}\b/gi,
  /\bSection\s+\d{1,3}[A-Za-z]?(?:\(\w+\))?\b/g,
  /\bNote\s+\d{1,2}\b/g,
];

function stripNonQuantities(text: string): string {
  let out = text;
  // Identifiers first: "Item 5.02" must not leave "5.02" behind.
  for (const re of IDENTIFIER_LIKE) out = out.replace(re, " ");
  for (const re of DATE_LIKE) out = out.replace(re, " ");
  return out;
}

function withCommas(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

/** Every string form in which a calculation output is allowed to be rendered. */
export function acceptedRenderings(value: CalcValue): readonly string[] {
  const out = new Set<string>();
  // A calculation loaded from a JSON column carries MoneyWireV1; the same
  // record in memory carries a bigint Money. `asMoney` collapses the two so a
  // serialized amount is never string-compared against a formatted one.
  const asMoneyValue = asMoney(value);
  if (asMoneyValue) {
    const units = toUnits(asMoneyValue);
    out.add(formatUSD(asMoneyValue));
    out.add(formatUSD(asMoneyValue, { compact: true }));
    out.add(withCommas(units));
    out.add(String(Math.round(units)));
    out.add(units.toFixed(2));
    out.add(`$${withCommas(units)}`);
    out.add(`$${Math.round(units)}`);
  } else if (typeof value === "number") {
    out.add(String(value));
    out.add(value.toFixed(0));
    out.add(value.toFixed(1));
    out.add(value.toFixed(2));
    out.add(withCommas(value));
    const pct = value * 100;
    out.add(`${pct}%`);
    out.add(`${pct.toFixed(0)}%`);
    out.add(`${pct.toFixed(1)}%`);
    out.add(`${value}%`);
    out.add(`${value.toFixed(0)}%`);
  } else if (typeof value === "string" || typeof value === "boolean") {
    out.add(String(value));
  }
  return [...out];
}

/**
 * Every number rendered in prose must resolve to a calculation output path.
 *
 * The second half — `untraced` — is the part that actually stops fabrication:
 * it scans the prose for numeric tokens the claim did NOT declare, and reports
 * any that no supporting passage quotes verbatim either.
 */
export function validateNumberTrace(
  claim: Claim,
  calculations: readonly Calculation[],
  passages: readonly Passage[] = [],
): NumberTraceResult {
  const byId = new Map(calculations.map((c) => [c.id, c]));
  const failures: NumberTraceFailure[] = [];
  const declaredOk: string[] = [];

  for (const num of claim.numbers) {
    const calc = byId.get(num.calculationId);
    if (!calc) {
      failures.push({
        claimId: claim.id,
        rendered: num.rendered,
        calculationId: num.calculationId,
        outputPath: num.outputPath,
        reason: "unknown_calculation",
      });
      continue;
    }
    const resolved = resolveOutputPath(calc.outputs, num.outputPath);
    if (!resolved.found || resolved.value === undefined) {
      failures.push({
        claimId: claim.id,
        rendered: num.rendered,
        calculationId: num.calculationId,
        outputPath: num.outputPath,
        reason: "unknown_output_path",
      });
      continue;
    }
    const accepted = acceptedRenderings(resolved.value);
    if (!accepted.includes(num.rendered)) {
      failures.push({
        claimId: claim.id,
        rendered: num.rendered,
        calculationId: num.calculationId,
        outputPath: num.outputPath,
        reason: "rendered_value_mismatch",
        acceptedRenderings: accepted,
      });
      continue;
    }
    declaredOk.push(num.rendered);
  }

  const supporting = passages.filter((p) => claim.passageIds.includes(p.id));
  const quotedText = [...supporting.map((p) => p.exactText), ...claim.quotes.map((q) => q.text)].join("\n");

  const untraced: string[] = [];
  for (const match of stripNonQuantities(claim.text).matchAll(NUMERIC_TOKEN)) {
    const token = match[0];
    if (declaredOk.some((d) => d.includes(token) || token.includes(d))) continue;
    if (quotedText.includes(token)) continue;
    untraced.push(token);
  }

  return { ok: failures.length === 0 && untraced.length === 0, failures, untraced };
}
