/**
 * Date extraction.
 *
 * Offer deadlines are the highest-stakes field in the document: get one wrong and
 * a user misses an exploding offer. So this module resolves only unambiguous
 * calendar dates and returns null - loudly, with a reason - for everything else.
 * "Two weeks from the date of this letter" is not a date we can compute, because
 * we do not know the date of the letter.
 */

import { span, type Span } from "./text";

export interface DateMatch {
  /** ISO 8601 calendar date, or null when the reference cannot be resolved. */
  readonly iso: string | null;
  readonly raw: string;
  readonly span: Span;
  readonly confidence: number;
  /** Present whenever iso is null, or when confidence was reduced. */
  readonly caveat: string | null;
}

const MONTHS: Readonly<Record<string, number>> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const MONTH_ALT =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

interface Pattern {
  readonly re: RegExp;
  readonly resolve: (m: RegExpExecArray) => DateMatch | null;
}

/** Patterns are tried in order; the first that yields a result wins for a span. */
const PATTERNS: readonly Pattern[] = [
  {
    // ISO: 2027-03-15
    re: /\b(\d{4})-(\d{2})-(\d{2})\b/g,
    resolve: (m) => build(m, Number(m[1]), Number(m[2]), Number(m[3]), 0.97, null),
  },
  {
    // March 15, 2027 / Mar 15 2027 / March 15th, 2027
    re: new RegExp(String.raw`\b(${MONTH_ALT})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})\b`, "gi"),
    resolve: (m) => build(m, Number(m[3]), monthNum(m[1]), Number(m[2]), 0.96, null),
  },
  {
    // 15 March 2027 / 15th of March, 2027
    re: new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${MONTH_ALT})\.?\s*,?\s*(\d{4})\b`, "gi"),
    resolve: (m) => build(m, Number(m[3]), monthNum(m[2]), Number(m[1]), 0.95, null),
  },
  {
    // 03/15/2027 or 3/15/27. Read as US month/day - this parser only claims US
    // jurisdiction coverage. When both components are <= 12 the reading is not
    // provable from the document, so confidence drops and the caveat says why.
    re: /\b(\d{1,2})[/.](\d{1,2})[/.](\d{2}|\d{4})\b/g,
    resolve: (m) => {
      const a = Number(m[1]);
      const b = Number(m[2]);
      const year = expandYear(Number(m[3]), m[3].length);
      const bothPlausible = a <= 12 && b <= 12;
      if (a > 12 && b > 12) return null;
      if (a > 12) {
        // Unambiguously day/month, i.e. NOT the US convention. Refuse rather
        // than silently switch interpretations mid-document.
        return {
          iso: null,
          raw: m[0],
          span: span(m.index, m.index + m[0].length),
          confidence: 0,
          caveat:
            "Numeric date does not fit the US month/day convention this parser reads; left unresolved.",
        };
      }
      return build(
        m,
        year,
        a,
        b,
        bothPlausible ? 0.62 : 0.9,
        bothPlausible
          ? "Numeric date read as US month/day; day/month would give a different date."
          : null,
      );
    },
  },
];

/** References that look like dates but cannot be resolved from the document alone. */
const UNRESOLVABLE: readonly (readonly [RegExp, string])[] = [
  [
    /\b(?:within|in)\s+(?:\w+|\d+)\s+(?:business\s+|calendar\s+|working\s+)?(?:days?|weeks?|months?|hours?)\b[^.\n]{0,60}/gi,
    "Relative deadline; the letter gives no anchor date to count from.",
  ],
  [
    /\b(?:two|three|four|five|seven|ten|fourteen|thirty|\d+)\s+(?:business\s+|calendar\s+)?(?:days?|weeks?)\s+from\s+(?:the\s+)?(?:date\s+of\s+)?(?:this\s+)?(?:letter|offer|receipt|today)\b/gi,
    "Relative deadline measured from an unstated letter date.",
  ],
  [
    /\b(?:next|this|the\s+following|the\s+coming)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|month|quarter)\b/gi,
    "Relative day reference with no anchor date.",
  ],
  [
    /\b(?:early|mid|late|the\s+beginning\s+of|the\s+end\s+of)[- ](?:january|february|march|april|may|june|july|august|september|october|november|december|q[1-4]|\d{4})\b/gi,
    "Approximate date; no calendar day stated.",
  ],
  [
    // A month and year with no day.
    new RegExp(String.raw`\b(?:${MONTH_ALT})\.?\s+(\d{4})\b(?!\s*,?\s*\d)`, "gi"),
    "Month and year given without a day.",
  ],
  [
    /\bT\s*B\s*D\b|\bto\s+be\s+determined\b|\bto\s+be\s+confirmed\b|\bmutually\s+agreed\b/gi,
    "Date explicitly left open in the document.",
  ],
];

/** Every resolvable date in the text, in document order. */
export function findDates(text: string): DateMatch[] {
  const out: DateMatch[] = [];
  const taken: Span[] = [];

  for (const p of PATTERNS) {
    const re = new RegExp(p.re.source, p.re.flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const s = span(m.index, m.index + m[0].length);
      if (overlapsAny(s, taken)) continue;
      const built = p.resolve(m);
      if (built === null) continue;
      taken.push(s);
      out.push(built);
    }
  }

  out.sort((a, b) => a.span.start - b.span.start);
  return out;
}

/** Date-shaped phrases we can locate but deliberately refuse to resolve. */
export function findUnresolvableDateRefs(text: string): DateMatch[] {
  const out: DateMatch[] = [];
  for (const [pattern, caveat] of UNRESOLVABLE) {
    const re = new RegExp(pattern.source, pattern.flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      out.push({
        iso: null,
        raw: m[0],
        span: span(m.index, m.index + m[0].length),
        confidence: 0,
        caveat,
      });
    }
  }
  out.sort((a, b) => a.span.start - b.span.start);
  return out;
}

/**
 * The best date reference inside a window, preferring a resolvable one. Returns
 * an unresolvable reference (iso: null) when that is all the window contains, so
 * the caller can report "a deadline exists but we could not compute it" rather
 * than "no deadline".
 */
export function dateNear(
  text: string,
  from: number,
  to: number,
  resolvable: readonly DateMatch[],
  unresolvable: readonly DateMatch[],
): DateMatch | null {
  for (const d of resolvable) {
    if (d.span.start >= from && d.span.start < to) return d;
  }
  for (const d of unresolvable) {
    if (d.span.start >= from && d.span.start < to) return d;
  }
  return null;
}

function build(
  m: RegExpExecArray,
  year: number,
  month: number,
  day: number,
  confidence: number,
  caveat: string | null,
): DateMatch | null {
  if (!isRealDate(year, month, day)) return null;
  const iso = `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
  return { iso, raw: m[0], span: span(m.index, m.index + m[0].length), confidence, caveat };
}

export function isRealDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) return false;
  if (!Number.isInteger(month) || month < 1 || month > 12) return false;
  if (!Number.isInteger(day) || day < 1) return false;
  return day <= daysInMonth(year, month);
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function monthNum(name: string): number {
  return MONTHS[name.toLowerCase().replace(/\.$/, "")] ?? 0;
}

/** Two-digit years: 00-79 map to 2000s, 80-99 to 1900s. */
function expandYear(n: number, digits: number): number {
  if (digits === 4) return n;
  return n < 80 ? 2000 + n : 1900 + n;
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

function overlapsAny(s: Span, taken: readonly Span[]): boolean {
  return taken.some((t) => s.start < t.end && t.start < s.end);
}
