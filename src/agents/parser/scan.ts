/**
 * Label-and-window scanning.
 *
 * Extraction is anchored on a LABEL ("base salary", "signing bonus") and then
 * looks for a value in a bounded window after it. The window stops at the first
 * sentence-terminating punctuation followed by whitespace, so a value belonging
 * to the next sentence is never attributed to this label. Newlines do NOT stop
 * the window, because offer letters routinely put a label and its value on two
 * lines of a table.
 */

import { span, widenToSentence, type Span } from "./text";

export interface LabelHit {
  readonly label: string;
  readonly span: Span;
  /** The bounded region after the label in which a value may be found. */
  readonly window: Span;
}

const DEFAULT_WINDOW = 120;

/**
 * The end of the value window that starts at `from`. Stops at `.`, `;`, `!` or
 * `?` followed by whitespace or end of text - but not at a decimal point, and
 * not at an abbreviation dot immediately followed by a digit.
 */
export function windowEnd(text: string, from: number, maxLen = DEFAULT_WINDOW): number {
  const hardEnd = Math.min(text.length, from + maxLen);
  for (let i = from; i < hardEnd; i += 1) {
    const ch = text.charAt(i);
    if (ch !== "." && ch !== ";" && ch !== "!" && ch !== "?") continue;
    const next = text.charAt(i + 1);
    if (next === "" || /\s/.test(next)) {
      // "Inc. is pleased" would cut here; that is fine, a value never follows a
      // company suffix. A decimal point never has whitespace after it.
      return i;
    }
  }
  return hardEnd;
}

/** Every occurrence of a label pattern, each with its bounded value window. */
export function findLabels(text: string, pattern: RegExp, maxLen = DEFAULT_WINDOW): LabelHit[] {
  const re = new RegExp(pattern.source, ensureGlobal(pattern.flags));
  const out: LabelHit[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    const end = m.index + m[0].length;
    out.push({
      label: m[0],
      span: span(m.index, end),
      window: span(end, windowEnd(text, end, maxLen)),
    });
  }
  return out;
}

/** The first label hit for any of the patterns, in pattern order. */
export function firstLabel(text: string, patterns: readonly RegExp[], maxLen = DEFAULT_WINDOW): LabelHit | null {
  for (const p of patterns) {
    const hits = findLabels(text, p, maxLen);
    if (hits.length > 0) return hits[0];
  }
  return null;
}

/** All label hits across several patterns, deduplicated by start offset. */
export function allLabels(text: string, patterns: readonly RegExp[], maxLen = DEFAULT_WINDOW): LabelHit[] {
  const seen = new Set<number>();
  const out: LabelHit[] = [];
  for (const p of patterns) {
    for (const hit of findLabels(text, p, maxLen)) {
      if (seen.has(hit.span.start)) continue;
      seen.add(hit.span.start);
      out.push(hit);
    }
  }
  out.sort((a, b) => a.span.start - b.span.start);
  return out;
}

/**
 * First capture-group match of `pattern`, with the span of the captured group
 * rather than the whole match, so the quoted evidence points at the value.
 */
export interface CaptureHit {
  readonly value: string;
  readonly span: Span;
  readonly matchSpan: Span;
}

export function firstCapture(text: string, pattern: RegExp, group = 1): CaptureHit | null {
  for (const hit of allCaptures(text, pattern, group)) return hit;
  return null;
}

export function allCaptures(text: string, pattern: RegExp, group = 1): CaptureHit[] {
  const re = new RegExp(pattern.source, ensureGlobal(pattern.flags));
  const out: CaptureHit[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    const captured = m[group];
    if (captured === undefined || captured === "") continue;
    const rel = m[0].indexOf(captured);
    const start = rel < 0 ? m.index : m.index + rel;
    out.push({
      value: captured,
      span: span(start, start + captured.length),
      matchSpan: span(m.index, m.index + m[0].length),
    });
  }
  return out;
}

/** The first pattern in the list that matches at all, with its match span. */
export function firstMatchOf(text: string, patterns: readonly RegExp[]): { span: Span; matched: string } | null {
  for (const p of patterns) {
    const re = new RegExp(p.source, p.flags.replace("g", ""));
    const m = re.exec(text);
    if (m !== null && m[0].length > 0) {
      return { span: span(m.index, m.index + m[0].length), matched: m[0] };
    }
  }
  return null;
}

/** The sentence-ish region containing an offset, for context tests. */
export function sentenceAt(text: string, index: number): Span {
  return widenToSentence(text, span(index, Math.min(text.length, index + 1)), 220, 220);
}

/** Text of a region around an offset, lowercased, for keyword tests. */
export function contextAround(text: string, index: number, back: number, fwd: number): string {
  return text
    .slice(Math.max(0, index - back), Math.min(text.length, index + fwd))
    .toLowerCase();
}

function ensureGlobal(flags: string): string {
  return flags.includes("g") ? flags : `${flags}g`;
}
