/**
 * Text primitives for the offer parser.
 *
 * Two transformations exist here and they are deliberately different:
 *
 *   normalizeForParsing()  — LENGTH-PRESERVING. Every character maps to exactly
 *                            one character, so an offset into the normalized
 *                            string is also a valid offset into the raw string.
 *                            This is what keeps `OfferField -> Passage -> exact
 *                            span of the original document` honest: we quote the
 *                            RAW text back to the user, not a cleaned-up copy.
 *
 *   sanitizeDocumentText() — NOT length-preserving (see ./sanitize.ts). It is
 *                            only ever applied on the way to a language model.
 *
 * The deterministic extractor runs on the normalized text. A regex cannot be
 * prompt-injected, so injection containment is not needed on that path.
 */

export interface Span {
  readonly start: number;
  readonly end: number;
}

export function span(start: number, end: number): Span {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
    throw new RangeError(`span(): invalid [${start}, ${end})`);
  }
  return { start, end };
}

/** Deterministic, offset-encoding passage id. Two runs over the same document agree. */
export function passageIdFor(s: Span): string {
  return `doc:${s.start}-${s.end}`;
}

/** Recover the offsets a passage id encodes. Returns null for a foreign id. */
export function spanFromPassageId(id: string): Span | null {
  const m = /^doc:(\d+)-(\d+)$/.exec(id);
  if (!m) return null;
  return span(Number(m[1]), Number(m[2]));
}

/**
 * One-to-one character folds. Every entry MUST be a single character mapping to
 * a single character; the length assertion below is the guard that keeps offsets
 * meaningful. Ligatures (ﬁ, ﬂ) are deliberately NOT folded because expanding them
 * would change the length — they are handled with regex alternation where needed.
 */
const CHAR_FOLD: ReadonlyMap<string, string> = buildFold([
  // apostrophes and primes
  [["\u2018", "\u2019", "\u201A", "\u201B", "\u2032", "\u00B4", "\u02BC"], "'"],
  // double quotes
  [["\u201C", "\u201D", "\u201E", "\u201F", "\u2033"], '"'],
  // dashes and minus signs
  [["\u2010", "\u2011", "\u2012", "\u2013", "\u2014", "\u2015", "\u2212", "\uFE58", "\uFF0D"], "-"],
  // every space-like character, including NBSP and the fixed-width spaces
  [
    [
      "\u00A0", "\u1680", "\u2000", "\u2001", "\u2002", "\u2003", "\u2004",
      "\u2005", "\u2006", "\u2007", "\u2008", "\u2009", "\u200A", "\u202F",
      "\u205F", "\u3000", "\u0009", "\u000B", "\u000C",
    ],
    " ",
  ],
  // Zero-width characters are a common OCR artefact and also a way to split a
  // keyword so it stops matching. Folding them to a space means the pattern
  // simply fails to match, which yields null - the safe direction.
  [["\u200B", "\u200C", "\u200D", "\uFEFF", "\u00AD", "\u2060"], " "],
  // A lone CR becomes a space so CRLF stays one line break and length is untouched.
  [["\r"], " "],
  // bullets
  [["\u2022", "\u00B7", "\u25CF", "\u25AA", "\u2043", "\u25E6"], "*"],
  // fullwidth punctuation seen in exported PDFs
  [["\uFF04"], "$"],
  [["\uFF05"], "%"],
  [["\uFF0C"], ","],
  [["\uFF1A"], ":"],
  [["\uFF1B"], ";"],
]);

function buildFold(groups: readonly (readonly [readonly string[], string])[]): ReadonlyMap<string, string> {
  const m = new Map<string, string>();
  for (const [chars, to] of groups) {
    for (const ch of chars) {
      /* c8 ignore next 3 */
      if (ch.length !== 1 || to.length !== 1) {
        throw new Error("buildFold(): folds must be one code unit to one code unit");
      }
      m.set(ch, to);
    }
  }
  return m;
}

export function normalizeForParsing(raw: string): string {
  let out = "";
  for (const ch of splitByCodeUnit(raw)) {
    out += CHAR_FOLD.get(ch) ?? ch;
  }
  /* c8 ignore next 3 */
  if (out.length !== raw.length) {
    throw new Error("normalizeForParsing(): fold changed length; offsets would be wrong");
  }
  return out;
}

/** Iterate by UTF-16 code unit so surrogate pairs are never split or remapped. */
function splitByCodeUnit(s: string): string[] {
  const out: string[] = new Array<string>(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charAt(i);
  return out;
}

/** Collapse runs of whitespace for display without touching the source offsets. */
export function squash(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** The raw slice a span points at, trimmed only for display. */
export function quote(raw: string, s: Span, maxChars = 240): string {
  const text = squash(raw.slice(s.start, s.end));
  return text.length <= maxChars ? text : `${text.slice(0, maxChars - 1)}…`;
}

/**
 * Widen a span to the surrounding sentence-ish window so a quoted passage reads
 * as a sentence rather than a bare number. Never crosses a blank line.
 */
export function widenToSentence(text: string, s: Span, maxBack = 160, maxFwd = 160): Span {
  let start = s.start;
  const backFloor = Math.max(0, s.start - maxBack);
  while (start > backFloor) {
    const ch = text.charAt(start - 1);
    if (ch === "\n" && text.charAt(start - 2) === "\n") break;
    if (ch === "\n") break;
    if ((ch === "." || ch === ";" || ch === "!" || ch === "?") && text.charAt(start) === " ") break;
    start -= 1;
  }
  let end = s.end;
  const fwdCeil = Math.min(text.length, s.end + maxFwd);
  while (end < fwdCeil) {
    const ch = text.charAt(end);
    if (ch === "\n") break;
    if (ch === "." && (end + 1 >= text.length || /\s/.test(text.charAt(end + 1)))) {
      end += 1;
      break;
    }
    end += 1;
  }
  while (start < end && /\s/.test(text.charAt(start))) start += 1;
  return span(start, end);
}

/** Case-insensitive window of text preceding an index, for label detection. */
export function before(text: string, index: number, chars: number): string {
  return text.slice(Math.max(0, index - chars), index).toLowerCase();
}

/** Case-insensitive window of text following an index. */
export function after(text: string, index: number, chars: number): string {
  return text.slice(index, Math.min(text.length, index + chars)).toLowerCase();
}
