import type { Finding, Passage, SourceRef } from "@/contracts/evidence";
import type { OfferField, ParsedOffer } from "@/contracts/offer";

import type { UnresolvedField } from "./record";

/** Structured values the caller already knows; they outrank anything parsed. */
export interface ParserHints {
  readonly employerName?: string;
  readonly roleTitle?: string;
  readonly level?: string;
  readonly locationLabel?: string;
}

export interface ParserInput {
  /** Raw document TEXT. PDF-to-text conversion happens upstream. */
  readonly documentText: string;
  readonly hints?: ParserHints;
  /** Stable id for the uploaded document; becomes the SourceRef key. */
  readonly documentKey?: string;
  /** Injected so a test run is deterministic. */
  readonly receivedAt?: string;
}

export type ParserMode = "deterministic" | "deterministic+narrated";

/**
 * The parser's payload.
 *
 * The brief specifies `{ offer, fields }`. Passages and sources are carried
 * alongside because AgentOutcome has no channel for them and an OfferField's
 * passageId is unresolvable without the passage it names. This is a superset,
 * so a consumer that only reads `offer` and `fields` is unaffected.
 */
export interface ParserData {
  readonly offer: ParsedOffer;
  readonly fields: readonly OfferField[];
  readonly passages: readonly Passage[];
  readonly sources: readonly SourceRef[];
  /** Fields the document mentioned but left genuinely ambiguous. */
  readonly unresolved: readonly UnresolvedField[];
  readonly mode: ParserMode;
  /** Plain-language notes, including which mode ran and why. */
  readonly notes: readonly string[];
  /** Present only when the optional narration path ran. */
  readonly narrative: string | null;
}

export type { UnresolvedField };

export interface ParserResultMeta {
  readonly findings: readonly Finding[];
}
