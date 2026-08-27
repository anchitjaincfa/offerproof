/**
 * The offer parser.
 *
 * Runs with NO model key and produces its full result: a ParsedOffer, one
 * OfferField per extracted value with a confidence and the character span it was
 * read from, the passages those spans quote, and findings for the clauses that
 * change what the offer is worth. A model, when one is configured, only writes
 * prose about that structure - it never supplies or revises a value.
 */

import type { AgentOutcome } from "@/contracts/evidence";
import type { OfferComponent, ParsedOffer } from "@/contracts/offer";

import { findAmounts } from "./amounts";
import { findDates, findUnresolvableDateRefs } from "./dates";
import { extractCash } from "./extract-cash";
import { extractEquity } from "./extract-equity";
import { extractMeta } from "./extract-meta";
import { extractSales } from "./extract-sales";
import { buildFindings } from "./findings";
import { Recorder } from "./record";
import { normalizeForParsing } from "./text";
import type { ParserData, ParserInput } from "./types";

export const PARSER_AGENT_KEY = "parser";

const NO_MODEL_NOTE =
  "Parsed with the deterministic extractor. No language model was involved: every " +
  "value below was read directly from the document text and quotes the exact span " +
  "it came from.";

export function parseOffer(input: ParserInput): AgentOutcome<ParserData> {
  const raw = input.documentText;

  if (typeof raw !== "string" || raw.trim().length === 0) {
    return { status: "no_data", reason: "The document contains no text to parse." };
  }

  if (raw.trim().length < 40) {
    return {
      status: "no_data",
      reason:
        "The document is too short to be an offer letter; it may be an image-only " +
        "PDF whose text layer did not extract.",
    };
  }

  // Length-preserving, so every offset below indexes the ORIGINAL document too.
  const text = normalizeForParsing(raw);

  const documentKey = input.documentKey ?? "user_document:offer";
  const rec = new Recorder(raw, documentKey);

  const amounts = findAmounts(text);
  const dates = findDates(text);
  const unresolvableDates = findUnresolvableDateRefs(text);

  const meta = extractMeta(text, rec, dates, unresolvableDates, {
    employerName: input.hints?.employerName,
    roleTitle: input.hints?.roleTitle,
    level: input.hints?.level,
    locationLabel: input.hints?.locationLabel,
  });

  const cash = extractCash(text, rec, amounts);
  const equity = extractEquity(text, rec, amounts);
  const sales = extractSales(text, rec, amounts, cash.baseSalary);

  const components = mergeComponents(cash.components, sales.components);

  const offer: ParsedOffer = {
    employerName: meta.employerName,
    roleTitle: meta.roleTitle,
    level: meta.level,
    locationLabel: meta.locationLabel,
    workMode: meta.workMode,
    currency: "USD",
    components,
    equity,
    startDate: meta.startDate,
    deadlineAt: meta.deadlineAt,
    jurisdiction: meta.jurisdiction,
  };

  const findings = buildFindings(text, offer, rec);

  const notes = [NO_MODEL_NOTE, ...sales.notes, ...unresolvedNotes(rec.unresolved)];

  const data: ParserData = {
    offer,
    fields: rec.fields,
    passages: rec.passages,
    sources: [
      {
        key: documentKey,
        kind: "user_document",
        canonicalUri: `offerproof:document/${encodeURIComponent(documentKey)}`,
        publisher: meta.employerName === "" ? "unknown employer" : meta.employerName,
        provenance: "user_supplied",
        fetchedAt: input.receivedAt ?? new Date().toISOString(),
        publishedAt: null,
      },
    ],
    unresolved: rec.unresolved,
    mode: "deterministic",
    notes,
    narrative: null,
  };

  // Every finding is constructed from a matched span, so this holds by
  // construction. The assertion is here so a future edit that breaks the
  // invariant fails loudly instead of shipping an uncited claim.
  const uncited = findings.filter((f) => f.passageIds.length === 0);
  /* c8 ignore next 3 */
  if (uncited.length > 0) {
    throw new Error(`parseOffer(): findings without a passage: ${uncited.map((f) => f.key).join(", ")}`);
  }

  return { status: "ok", data, findings };
}

/**
 * Sales terms can produce a target_bonus that duplicates one found by the cash
 * extractor. The sales reading wins, because it carries the quota, ramp and
 * accelerator context that determines whether the target is realistic.
 */
function mergeComponents(
  cash: readonly OfferComponent[],
  sales: readonly OfferComponent[],
): readonly OfferComponent[] {
  if (sales.length === 0) return cash;
  const overridden = new Set(sales.map((c) => c.kind));
  return [...cash.filter((c) => !overridden.has(c.kind)), ...sales];
}

function unresolvedNotes(unresolved: readonly { path: string; reason: string }[]): string[] {
  return unresolved.map((u) => `${u.path} was left blank: ${u.reason}`);
}
