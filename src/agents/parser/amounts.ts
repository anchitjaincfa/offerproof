/**
 * Currency amount scanning.
 *
 * The one rule that matters: a bare integer is NOT money. "4-year vesting",
 * "L5", "15%", "2027" and "20,000 shares" all contain digits and none of them is
 * a dollar figure. A token is only accepted as money when it carries a currency
 * marker ($ / USD / dollars), a magnitude suffix (k / m), or thousands grouping.
 * Everything else is left alone, because a wrong number is worse than no number.
 */

import type { Money } from "@/contracts/money";
import { moneyFromDecimal, scale } from "@/domain/money/money";
import { after, before, span, type Span } from "./text";

export type Periodicity =
  | "annual"
  | "monthly"
  | "semimonthly"
  | "biweekly"
  | "weekly"
  | "daily"
  | "hourly"
  | "unstated";

/**
 * Hours per year used to annualise an hourly rate. 2,080 = 40 h/week x 52 weeks,
 * the US convention for a full-time exempt-equivalent year. It is a convention,
 * not a fact about the offer, so anything derived from it is flagged.
 */
export const HOURS_PER_YEAR = 2080;

const PERIOD_MULTIPLIER: Readonly<Record<Exclude<Periodicity, "unstated">, number>> = {
  annual: 1,
  monthly: 12,
  semimonthly: 24,
  biweekly: 26,
  weekly: 52,
  daily: 260,
  hourly: HOURS_PER_YEAR,
};

export interface AmountMatch {
  readonly raw: string;
  readonly span: Span;
  /** The literal amount as written, before any period conversion. */
  readonly value: Money;
  /** value x periods-per-year, or null when the period is unknown or ambiguous. */
  readonly annualized: Money | null;
  readonly periodicity: Periodicity;
  /** True when the document states the period; false when we inferred nothing. */
  readonly explicitPeriod: boolean;
  /**
   * True when the document states a cadence we cannot convert - "per pay period"
   * is 12, 24 or 26 payments depending on the payroll calendar, which the letter
   * does not tell us. Callers MUST NOT annualise these.
   */
  readonly ambiguousPeriod: boolean;
  readonly hadCurrencyMarker: boolean;
  /** True for "up to $10,000" style caps, which are a ceiling and not a promise. */
  readonly isCapped: boolean;
}

/**
 * Named groups:
 *   pre  - leading currency marker
 *   num  - the digits
 *   suf  - magnitude suffix
 *   post - trailing currency word
 */
const AMOUNT_RE = new RegExp(
  String.raw`(?<pre>US\$|USD\s*\$?|CAD\s*\$?|\$)?\s{0,2}` +
    String.raw`(?<num>\d{1,3}(?:,\d{3})+(?:\.\d{1,4})?|\d+(?:\.\d{1,4})?)` +
    String.raw`(?:\s{0,2}(?<suf>[kK](?![a-zA-Z])|[mM](?![a-zA-Z])|thousand|million))?` +
    String.raw`(?:\s{0,2}(?<post>USD|US dollars|dollars))?`,
  "g",
);

const PERIOD_AFTER: readonly (readonly [RegExp, Periodicity])[] = [
  [/^[\s.,)]{0,3}(?:per\s+year|per\s+annum|a\s+year|each\s+year|\/\s*(?:yr|year)|annually|annualized|annualised|per\s+calendar\s+year|on\s+an\s+annualized\s+basis)/i, "annual"],
  [/^[\s.,)]{0,3}(?:per\s+month|a\s+month|each\s+month|\/\s*(?:mo|month)|monthly)/i, "monthly"],
  [/^[\s.,)]{0,3}(?:per\s+hour|an\s+hour|\/\s*(?:hr|hour)|hourly)/i, "hourly"],
  [/^[\s.,)]{0,3}(?:semi-?monthly|twice\s+(?:per\s+|a\s+)?month)/i, "semimonthly"],
  [/^[\s.,)]{0,3}(?:bi-?weekly|every\s+(?:two|other)\s+weeks?|fortnightly)/i, "biweekly"],
  [/^[\s.,)]{0,3}(?:per\s+week|a\s+week|\/\s*(?:wk|week)|weekly)/i, "weekly"],
  [/^[\s.,)]{0,3}(?:per\s+day|a\s+day|daily|per\s+diem)/i, "daily"],
];

/**
 * A stated cadence we deliberately refuse to convert. "Per pay period" is 12, 24
 * or 26 payments a year and the letter does not say which.
 */
const AMBIGUOUS_PERIOD_AFTER =
  /^[\s.,)]{0,3}(?:per\s+pay\s+period|each\s+pay\s+period|per\s+paycheck|per\s+period|per\s+cycle|per\s+installment|per\s+instalment)/i;

const PERIOD_BEFORE: readonly (readonly [RegExp, Periodicity])[] = [
  [/\b(?:annual|annualized|annualised|yearly|per[- ]annum)\b[^.;\n]{0,44}$/i, "annual"],
  [/\bmonthly\b[^.;\n]{0,30}$/i, "monthly"],
  [/\bhourly\b[^.;\n]{0,30}$/i, "hourly"],
  [/\bbi-?weekly\b[^.;\n]{0,30}$/i, "biweekly"],
  [/\bsemi-?monthly\b[^.;\n]{0,30}$/i, "semimonthly"],
  [/\bweekly\b[^.;\n]{0,30}$/i, "weekly"],
];

/**
 * Nouns that turn a grouped number into a COUNT rather than an amount. Without
 * this, "20,000 restricted stock units" parses as $20,000 - the single most
 * damaging false positive available to this scanner, because it invents a cash
 * component out of an equity grant.
 */
const NON_MONEY_UNIT_AFTER = new RegExp(
  String.raw`^[\s.,)]{0,3}` +
    // Up to three qualifiers, so "20,000 restricted stock units" is caught too.
    String.raw`(?:(?:restricted|incentive|common|ordinary|preferred|non-?qualified|nonqualified|stock|share|vested|unvested|additional|new|class\s+[A-Z])\s+){0,3}` +
    String.raw`(?:shares?|shs|units?|rsus?|isos?|nsos?|options?|employees?|people|headcount|hours?|days?|weeks?|months?|years?|square\s+feet|sq\.?\s?ft|points?|bps|customers?|accounts?|users?|seats?|licen[cs]es?)\b`,
  "i",
);

const CAP_BEFORE = /\b(?:up\s+to|no\s+more\s+than|not\s+to\s+exceed|maximum\s+of|capped\s+at|as\s+much\s+as)\b[^.;\n]{0,24}$/i;

/** Every currency amount in the text, in document order. */
export function findAmounts(text: string): AmountMatch[] {
  const out: AmountMatch[] = [];
  const re = new RegExp(AMOUNT_RE.source, AMOUNT_RE.flags);
  let m: RegExpExecArray | null;

  while ((m = re.exec(text)) !== null) {
    const g = m.groups ?? {};
    const numRaw = g.num ?? "";
    if (numRaw === "") continue;

    const pre = g.pre ?? "";
    const suf = g.suf ?? "";
    const post = g.post ?? "";
    const grouped = numRaw.includes(",");
    const hadCurrencyMarker = pre !== "" || post !== "";

    // The acceptance gate. Without one of these three signals it is just a number.
    if (!hadCurrencyMarker && suf === "" && !grouped) continue;

    // The value is carried as an exact decimal STRING all the way into Money.
    // Parsing to a float first would round a figure like 12,345,678.91 before it
    // ever reached the bigint domain, which is the exact failure this codebase
    // uses micros to avoid.
    const plainDigits = numRaw.replace(/,/g, "");
    if (!/^\d+(?:\.\d+)?$/.test(plainDigits)) continue;

    const decimalString = shiftDecimal(plainDigits, magnitudeShift(suf));

    // A magnitude suffix with no currency marker is only money in a compensation
    // context ("180k"); guard against "4k resolution"-style noise. The comparison
    // is a plausibility gate only - the float never reaches the stored value.
    const approxUnits = Number(decimalString);
    if (!Number.isFinite(approxUnits)) continue;
    if (!hadCurrencyMarker && !grouped && approxUnits < 1000) continue;

    const start = m.index + leadingWhitespace(m[0]);
    const end = m.index + m[0].length;
    const s = span(start, end);

    const tail = after(text, end, 40);
    const head = before(text, start, 70);

    // A grouped or suffixed number followed by a unit noun is a count, not money.
    if (!hadCurrencyMarker && NON_MONEY_UNIT_AFTER.test(tail)) continue;

    let periodicity: Periodicity = "unstated";
    let explicitPeriod = false;
    let ambiguousPeriod = false;

    if (AMBIGUOUS_PERIOD_AFTER.test(tail)) {
      ambiguousPeriod = true;
      explicitPeriod = true;
    } else {
      for (const [re2, p] of PERIOD_AFTER) {
        if (re2.test(tail)) {
          periodicity = p;
          explicitPeriod = true;
          break;
        }
      }
      if (!explicitPeriod) {
        for (const [re2, p] of PERIOD_BEFORE) {
          if (re2.test(head)) {
            periodicity = p;
            explicitPeriod = true;
            break;
          }
        }
      }
    }

    const value = moneyFromDecimal(decimalString);
    out.push({
      raw: text.slice(start, end),
      span: s,
      value,
      annualized: ambiguousPeriod ? null : annualize(value, periodicity),
      periodicity,
      explicitPeriod,
      ambiguousPeriod,
      hadCurrencyMarker,
      isCapped: CAP_BEFORE.test(head),
    });
  }

  return out;
}

/** value x periods-per-year. Returns null for an unknown cadence - never guesses. */
export function annualize(value: Money, periodicity: Periodicity): Money | null {
  if (periodicity === "unstated") return null;
  const factor = PERIOD_MULTIPLIER[periodicity];
  return factor === 1 ? value : scale(value, factor);
}

/** Decimal places to shift left for a magnitude suffix: k = 3, m = 6. */
function magnitudeShift(suffix: string): number {
  const s = suffix.toLowerCase();
  if (s === "k" || s === "thousand") return 3;
  if (s === "m" || s === "million") return 6;
  return 0;
}

/**
 * Multiply a decimal string by 10^places without going through a float.
 * "180" x 10^3 -> "180000"; "1.5" x 10^6 -> "1500000"; "0.25" x 10^3 -> "250".
 */
export function shiftDecimal(decimal: string, places: number): string {
  if (places === 0) return decimal;
  const dot = decimal.indexOf(".");
  const intPart = dot < 0 ? decimal : decimal.slice(0, dot);
  const fracPart = dot < 0 ? "" : decimal.slice(dot + 1);
  if (places >= fracPart.length) {
    return intPart + fracPart + "0".repeat(places - fracPart.length);
  }
  return `${intPart}${fracPart.slice(0, places)}.${fracPart.slice(places)}`;
}

function leadingWhitespace(matched: string): number {
  const m = /^\s*/.exec(matched);
  return m === null ? 0 : m[0].length;
}

/** The first amount whose span starts inside [from, to). */
export function firstAmountIn(amounts: readonly AmountMatch[], from: number, to: number): AmountMatch | null {
  for (const a of amounts) {
    if (a.span.start >= from && a.span.start < to) return a;
  }
  return null;
}

/** A percentage written as "15%" or "15 percent", returned as a 0..1 fraction. */
export interface PercentMatch {
  readonly raw: string;
  readonly span: Span;
  readonly fraction: number;
}

const PERCENT_RE = /(\d{1,3}(?:\.\d{1,2})?)\s*(?:%|percent\b|per\s?cent\b)/gi;

export function findPercents(text: string): PercentMatch[] {
  const out: PercentMatch[] = [];
  const re = new RegExp(PERCENT_RE.source, PERCENT_RE.flags);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const n = Number(m[1]);
    if (!Number.isFinite(n) || n < 0 || n > 100) continue;
    out.push({ raw: m[0], span: span(m.index, m.index + m[0].length), fraction: n / 100 });
  }
  return out;
}

/** Integer counts written with optional thousands grouping ("20,000 shares"). */
export function parseCount(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isSafeInteger(n) ? n : null;
}
