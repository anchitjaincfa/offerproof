import type { Passage } from "@/contracts/evidence";
import type { Claim } from "./claim";
import { bytesEqual, utf8Bytes } from "./snapshot";

export type CitationFailureReason =
  | "passage_not_found"
  | "quote_not_byte_matching";

export interface CitationFailure {
  readonly claimId: string;
  readonly passageId: string;
  readonly reason: CitationFailureReason;
  readonly quoted: string;
  readonly passageText: string | null;
}

export interface CitationResult {
  readonly ok: boolean;
  readonly failures: readonly CitationFailure[];
  readonly checked: number;
}

export interface CitationOptions {
  /**
   * A quote may be a contiguous byte-exact SPAN of the passage rather than the
   * whole passage. It is still byte-exact: no trimming, no whitespace
   * collapsing, no smart-quote normalization. Set false to demand whole-passage
   * equality.
   */
  readonly allowSubspan?: boolean;
}

function containsBytes(haystack: Uint8Array, needle: Uint8Array): boolean {
  if (needle.length === 0) return false;
  if (needle.length > haystack.length) return false;
  outer: for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Every quote in the claim must byte-match the passage it names.
 *
 * This is the check that catches a paraphrase presented as a quotation, and a
 * quotation whose number was edited after the fact. Both are delivery-stopping.
 */
export function validateCitation(
  claim: Claim,
  passages: readonly Passage[],
  options: CitationOptions = {},
): CitationResult {
  const allowSubspan = options.allowSubspan ?? true;
  const byId = new Map(passages.map((p) => [p.id, p]));
  const failures: CitationFailure[] = [];

  for (const pid of claim.passageIds) {
    if (!byId.has(pid)) {
      failures.push({
        claimId: claim.id,
        passageId: pid,
        reason: "passage_not_found",
        quoted: "",
        passageText: null,
      });
    }
  }

  for (const quote of claim.quotes) {
    const passage = byId.get(quote.passageId);
    if (!passage) {
      failures.push({
        claimId: claim.id,
        passageId: quote.passageId,
        reason: "passage_not_found",
        quoted: quote.text,
        passageText: null,
      });
      continue;
    }
    const quoteBytes = utf8Bytes(quote.text);
    const passageBytes = utf8Bytes(passage.exactText);
    const matched = allowSubspan
      ? bytesEqual(quoteBytes, passageBytes) || containsBytes(passageBytes, quoteBytes)
      : bytesEqual(quoteBytes, passageBytes);
    if (!matched) {
      failures.push({
        claimId: claim.id,
        passageId: quote.passageId,
        reason: "quote_not_byte_matching",
        quoted: quote.text,
        passageText: passage.exactText,
      });
    }
  }

  return { ok: failures.length === 0, failures, checked: claim.quotes.length + claim.passageIds.length };
}
