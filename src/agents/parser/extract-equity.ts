/**
 * Equity terms, including the quotedBasis determination.
 *
 * quotedBasis is the highest-leverage field this parser produces. When a letter
 * values a grant at the price investors paid in the last priced round, that
 * number is not what the shares are worth to an employee: preferred stock
 * carries a liquidation preference the employee's common stock does not. Marking
 * the basis as "preferred_price" is what lets everything downstream refuse to
 * treat the quoted figure as an equity value at all.
 */

import type { EquityInstrument, EquityTerms, VestingCadence, VestingSchedule } from "@/contracts/offer";
import { encodeMoney } from "@/contracts/wire";
import type { Money } from "@/contracts/money";

import { parseCount, type AmountMatch } from "./amounts";
import type { Recorder } from "./record";
import { allCaptures, contextAround, firstCapture, firstMatchOf, sentenceAt } from "./scan";
import { span, squash, type Span } from "./text";
import { buildTranches, isStandardFourYear, standardSchedule } from "./vesting";

const UNIT_PATTERNS: readonly RegExp[] = [
  /\b(?:option|options)\s+to\s+purchase\s+([\d,]{3,12})\s+shares\b/gi,
  /\b(?:grant|award|grant\s+of|award\s+of)\s+(?:you\s+)?(?:of\s+)?([\d,]{3,12})\s+(?:restricted\s+stock\s+units?|RSUs?|shares?|stock\s+options?|options?|incentive\s+stock\s+options?|ISOs?|non-?qualified\s+stock\s+options?|NSOs?)\b/gi,
  /\b([\d,]{3,12})\s+(?:restricted\s+stock\s+units?|RSUs?)\b/gi,
  /\b([\d,]{3,12})\s+(?:incentive\s+stock\s+options?|ISOs?|non-?qualified\s+stock\s+options?|NSOs?|NQSOs?|stock\s+options?|options?)\b/gi,
  /\b([\d,]{3,12})\s+shares?\s+of\s+(?:the\s+Company'?s?\s+)?(?:common\s+stock|Class\s+[A-Z]\s+common\s+stock)\b/gi,
];

/** Instruments the document names outright. These are identifications. */
const SPECIFIC_INSTRUMENT_RULES: readonly (readonly [RegExp, EquityInstrument])[] = [
  [/\brestricted\s+stock\s+units?\b|\bRSUs?\b/i, "RSU"],
  [/\bincentive\s+stock\s+options?\b|\bISOs?\b/i, "ISO"],
  [/\bnon-?qualified\s+stock\s+options?\b|\bnon-?statutory\s+stock\s+options?\b|\bNSOs?\b|\bNQSOs?\b/i, "NSO"],
];

/** Options of a type the document never states. */
const GENERIC_OPTION_RE = /\bstock\s+options?\b|\boption\s+to\s+purchase\b|\boptions?\b/i;

const STRIKE_PATTERNS: readonly RegExp[] = [
  /\b(?:exercise|strike|purchase)\s+price\s+(?:of|is|:|shall\s+be|equal\s+to|set\s+at)?\s*/gi,
  /\bpriced?\s+at\s+/gi,
];

const QUOTED_VALUE_PATTERNS: readonly RegExp[] = [
  /\b(?:valued\s+at|value\s+of|worth|aggregate\s+(?:grant\s+)?value\s+of|total\s+(?:grant\s+)?value\s+of|grant\s+value\s+of|equity\s+value\s+of|target\s+(?:equity\s+)?value\s+of)\s*(?:approximately|approx\.?|about|roughly|circa|~)?\s*/gi,
];

/**
 * Basis markers, most specific first. Proximity to the quoted figure decides
 * between them; on a tie preferred_price wins, because reporting a preferred
 * basis that was really a 409A is a false alarm the user can dismiss, while the
 * reverse silently hands them a number that overstates what they own.
 */
const BASIS_MARKERS: readonly (readonly [RegExp, "preferred_price" | "409a" | "public_market"])[] = [
  [
    /\bpreferred\s+(?:share\s+|stock\s+)?price\b|\bprice\s+per\s+share\s+(?:paid\s+)?(?:by|in)\s+(?:our\s+)?investors\b|\bmost\s+recent\s+(?:preferred\s+|priced\s+|equity\s+)?(?:financing|round|raise)\b|\bpriced\s+round\b|\bpost-?money\s+(?:valuation|price)\b|\bSeries\s+[A-Z]-?\d?\s+(?:preferred\s+)?(?:price|share\s+price|financing|round)\b|\blast\s+round'?s?\s+price\b|\bper-?share\s+price\s+of\s+our\s+(?:most\s+recent|last)\b/i,
    "preferred_price",
  ],
  [/\b409A\b|\bfair\s+market\s+value\s+as\s+determined\s+by\s+the\s+Board\b|\bindependent\s+valuation\b/i, "409a"],
  [
    /\bclosing\s+price\b|\bNASDAQ\b|\bNYSE\b|\btrading\s+days\b|\bpublicly\s+traded\b|\bpublic\s+market\s+price\b|\bvolume-?weighted\s+average\s+price\b|\bVWAP\b/i,
    "public_market",
  ],
];

const VESTING_KEYWORD = /\bvest(?:s|ed|ing)?\b|\bcliff\b|\bvesting\s+schedule\b/i;

const WORD_NUMBERS: Readonly<Record<string, number>> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, twelve: 12, eighteen: 18, twentyfour: 24, "twenty-four": 24,
  thirtysix: 36, "thirty-six": 36, fortyeight: 48, "forty-eight": 48,
};

export function extractEquity(
  text: string,
  rec: Recorder,
  amounts: readonly AmountMatch[],
): EquityTerms | null {
  const unitHit = findUnits(text);
  const instrument = classifyInstrument(text, unitHit?.span ?? null, rec);

  const hasEquityLanguage =
    unitHit !== null || instrument !== "none" || VESTING_KEYWORD.test(text) || /\bequity\b/i.test(text);

  if (!hasEquityLanguage) {
    rec.defaultField("equity", null);
    return null;
  }

  const units = readUnits(text, rec, unitHit);
  const strike = readStrike(text, rec, amounts, instrument);
  const quoted = readQuotedValue(text, rec, amounts);
  const vesting = readVesting(text, rec);

  return {
    instrument,
    units,
    strike,
    quotedValue: quoted.value,
    quotedBasis: quoted.basis,
    vesting,
  };
}

interface UnitHit {
  readonly raw: string;
  readonly span: Span;
}

function findUnits(text: string): UnitHit | null {
  for (const p of UNIT_PATTERNS) {
    const hits = allCaptures(text, p);
    for (const hit of hits) {
      if (parseCount(hit.value) !== null) return { raw: hit.value, span: hit.span };
    }
  }
  return null;
}

function readUnits(text: string, rec: Recorder, hit: UnitHit | null): number | null {
  const path = "equity.units";
  if (hit === null) {
    rec.defaultField(path, null);
    return null;
  }

  // A second, different unit count in the document means we cannot tell which
  // grant the letter is describing.
  const all = new Set<number>();
  for (const p of UNIT_PATTERNS) {
    for (const c of allCaptures(text, p)) {
      const n = parseCount(c.value);
      if (n !== null) all.add(n);
    }
  }

  if (all.size > 1) {
    rec.ambiguous(
      path,
      `The letter states more than one share or unit count (${[...all].join(", ")}); no single grant size can be attributed.`,
      hit.span,
      "equity units",
    );
    return null;
  }

  const n = parseCount(hit.raw);
  if (n === null) {
    rec.defaultField(path, null);
    return null;
  }
  rec.field(path, n, 0.93, hit.span, "equity units");
  return n;
}

function classifyInstrument(text: string, unitsSpan: Span | null, rec: Recorder): EquityInstrument {
  // Prefer the wording immediately around the grant itself over anything else in
  // the document, since boilerplate often names several instrument types.
  const local = unitsSpan === null ? "" : contextAround(text, unitsSpan.start, 40, 140);

  // "options_unspecified" is a FALLBACK, not an identification: "an option to
  // purchase 60,000 shares" is how a letter opens before the next sentence says
  // "granted as incentive stock options". Taking the vague local reading there
  // would report NSO-vs-ISO tax treatment the document actually specifies, so a
  // specific instrument anywhere in the document beats a vague local one.
  for (const [re, instrument] of SPECIFIC_INSTRUMENT_RULES) {
    if (local !== "" && re.test(local)) {
      rec.field("equity.instrument", instrument, 0.92, unitsSpan, "equity instrument");
      return instrument;
    }
  }

  for (const [re, instrument] of SPECIFIC_INSTRUMENT_RULES) {
    const m = firstMatchOf(text, [re]);
    if (m !== null) {
      rec.field("equity.instrument", instrument, 0.85, m.span, "equity instrument");
      return instrument;
    }
  }

  const vague = firstMatchOf(text, [GENERIC_OPTION_RE]);
  if (vague !== null) {
    rec.field("equity.instrument", "options_unspecified", 0.7, vague.span, "equity instrument");
    return "options_unspecified";
  }

  rec.defaultField("equity.instrument", "none");
  return "none";
}

function readStrike(
  text: string,
  rec: Recorder,
  amounts: readonly AmountMatch[],
  instrument: EquityInstrument,
): Money | null {
  const path = "equity.strike";
  if (instrument === "RSU" || instrument === "none") {
    // RSUs have no strike price. Recording "none" is a fact, not a gap.
    rec.defaultField(path, null);
    return null;
  }

  for (const p of STRIKE_PATTERNS) {
    for (const c of allCaptures(text, p, 0)) {
      const from = c.matchSpan.end;
      const amt = amounts.find((a) => a.span.start >= from && a.span.start <= from + 24);
      if (amt === undefined) continue;
      rec.field(path, encodeMoney(amt.value), 0.9, amt.span, "strike price");
      return amt.value;
    }
  }

  rec.defaultField(path, null);
  return null;
}

interface QuotedValue {
  readonly value: Money | null;
  readonly basis: EquityTerms["quotedBasis"];
}

function readQuotedValue(text: string, rec: Recorder, amounts: readonly AmountMatch[]): QuotedValue {
  const valuePath = "equity.quotedValue";
  const basisPath = "equity.quotedBasis";

  let found: AmountMatch | null = null;

  outer: for (const p of QUOTED_VALUE_PATTERNS) {
    for (const c of allCaptures(text, p, 0)) {
      const sentence = sentenceAt(text, c.matchSpan.start);
      const context = text.slice(sentence.start, sentence.end).toLowerCase();
      if (!/\bequity\b|\brsu\b|\brsus\b|\boption\b|\boptions\b|\bshare\b|\bshares\b|\bgrant\b|\bstock\b/.test(context)) {
        continue;
      }
      const from = c.matchSpan.end;
      const amt = amounts.find((a) => a.span.start >= from && a.span.start <= from + 30);
      if (amt === undefined) continue;
      found = amt;
      break outer;
    }
  }

  // "$400,000 in RSUs" - value stated before the instrument.
  if (found === null) {
    const alt = firstCapture(text, /\bin\s+(?:RSUs?|restricted\s+stock\s+units?|equity|stock\s+options?)\b/gi, 0);
    if (alt !== null) {
      const amt = [...amounts].reverse().find((a) => a.span.end <= alt.span.start && alt.span.start - a.span.end <= 6);
      if (amt !== undefined) found = amt;
    }
  }

  if (found === null) {
    rec.defaultField(valuePath, null);
    // No value was quoted, so no basis was stated either. "unstated" is the
    // honest answer and it is what downstream logic keys on.
    rec.field(basisPath, "unstated", 0.9, null, "equity valuation basis");
    return { value: null, basis: "unstated" };
  }

  rec.field(valuePath, encodeMoney(found.value), 0.88, found.span, "quoted equity value");
  const basis = detectBasis(text, found.span, rec);
  return { value: found.value, basis };
}

function detectBasis(text: string, valueSpan: Span, rec: Recorder): EquityTerms["quotedBasis"] {
  const basisPath = "equity.quotedBasis";
  const window = { start: Math.max(0, valueSpan.start - 320), end: Math.min(text.length, valueSpan.end + 400) };
  const slice = text.slice(window.start, window.end);

  let best: { basis: "preferred_price" | "409a" | "public_market"; distance: number; at: Span } | null = null;

  for (const [re, basis] of BASIS_MARKERS) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
    let m: RegExpExecArray | null;
    while ((m = g.exec(slice)) !== null) {
      const absStart = window.start + m.index;
      const distance = distanceTo(valueSpan, absStart, absStart + m[0].length);
      const at = span(absStart, absStart + m[0].length);
      if (best === null || distance < best.distance) {
        best = { basis, distance, at };
      } else if (distance === best.distance && basis === "preferred_price") {
        best = { basis, distance, at };
      }
    }
  }

  if (best === null) {
    rec.field(basisPath, "unstated", 0.85, valueSpan, "equity valuation basis");
    return "unstated";
  }

  rec.field(basisPath, best.basis, best.basis === "preferred_price" ? 0.9 : 0.86, best.at, "equity valuation basis");
  return best.basis;
}

function distanceTo(target: Span, start: number, end: number): number {
  if (end < target.start) return target.start - end;
  if (start > target.end) return start - target.end;
  return 0;
}

function readVesting(text: string, rec: Recorder): VestingSchedule | null {
  if (!VESTING_KEYWORD.test(text)) {
    rec.defaultField("equity.vesting", null);
    return null;
  }

  const total = readTotalMonths(text, rec);
  const cliff = readCliffMonths(text, rec);
  const acceleration = readAcceleration(text, rec);
  const cadence = readCadence(text, rec);
  const cliffFraction = readCliffFraction(text);
  const yearlyFractions = readYearlySchedule(text);

  if (total === null && cliff === null && acceleration === "unknown") {
    rec.ambiguous(
      "equity.vesting",
      "The letter mentions vesting but states neither a duration nor a cliff.",
      null,
      "vesting",
    );
    return null;
  }

  const trancheInput = {
    totalMonths: total,
    cliffMonths: cliff,
    cadence,
    cliffFraction,
    yearlyFractions: yearlyFractions === null ? null : yearlyFractions.fractions,
  };

  // The contract ships the standard shape as a constant; when the letter says
  // "four-year vesting with a one-year cliff" and nothing more, that IS the
  // schedule, and using the shared constant keeps it byte-identical everywhere.
  if (isStandardFourYear(trancheInput)) {
    rec.field("equity.vesting.tranches", standardSchedule(acceleration).tranches, 0.9, null, "vesting schedule");
    return standardSchedule(acceleration);
  }

  const built = buildTranches(trancheInput);
  if (built.reason !== null) {
    rec.ambiguous("equity.vesting.tranches", built.reason, yearlyFractions?.span ?? null, "vesting schedule");
  } else {
    rec.field("equity.vesting.tranches", built.tranches, 0.85, yearlyFractions?.span ?? null, "vesting schedule");
  }

  return {
    totalMonths: total ?? 0,
    cliffMonths: cliff ?? 0,
    tranches: built.tranches,
    acceleration,
  };
}

const CADENCE_RULES: readonly (readonly [RegExp, VestingCadence])[] = [
  [/\bvest\w*[^.\n]{0,60}\bmonthly\b|\bmonthly\s+(?:thereafter|installments?|vesting)\b|\b1\/48th\b|\bin\s+equal\s+monthly\b/i, "monthly"],
  [/\bvest\w*[^.\n]{0,60}\bquarterly\b|\bquarterly\s+(?:thereafter|installments?|vesting)\b/i, "quarterly"],
  [/\bsemi-?annual(?:ly)?\b/i, "semiannual"],
  [/\bvest\w*[^.\n]{0,60}\bannually\b|\bannual\s+installments?\b|\bin\s+equal\s+annual\b|\beach\s+year\s+thereafter\b/i, "annual"],
];

function readCadence(text: string, rec: Recorder): VestingCadence {
  for (const [re, cadence] of CADENCE_RULES) {
    const m = firstMatchOf(text, [re]);
    if (m !== null) {
      rec.field("equity.vesting.cadence", cadence, 0.85, m.span, "vesting cadence");
      return cadence;
    }
  }
  // Monthly after the cliff is the overwhelmingly common shape, but it is an
  // assumption rather than a reading, so it is recorded as a default.
  rec.defaultField("equity.vesting.cadence", "monthly");
  return "monthly";
}

/** A stated share vesting at the cliff, e.g. "25% vests after 12 months". */
function readCliffFraction(text: string): number | null {
  const re =
    /(\d{1,3})\s*%[^.\n]{0,70}?\bvest\w*\s+(?:on|after|upon|at)\s+(?:the\s+)?(?:your\s+)?(?:first\s+anniversary|12[- ]month|twelve[- ]month|one[- ]year|1[- ]year|first\s+year)\b/i;
  const m = re.exec(text);
  if (m === null) return null;
  const pct = Number(m[1]);
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100) return null;
  return pct / 100;
}

const TOTAL_PATTERNS: readonly RegExp[] = [
  /\bvest(?:s|ing)?\s+(?:ratably\s+|monthly\s+|quarterly\s+|annually\s+)?over\s+(?:a\s+period\s+of\s+)?(\w+|\d{1,2})[- ](?:year|years)\b/gi,
  /\b(\w+|\d{1,2})[- ]year\s+vesting(?:\s+(?:schedule|period|term))?\b/gi,
  /\bvest(?:s|ing)?\s+(?:ratably\s+|monthly\s+|quarterly\s+)?over\s+(\d{1,3})\s+months\b/gi,
  /\bvesting\s+(?:period|schedule)\s+of\s+(\w+|\d{1,2})\s+years\b/gi,
];

function readTotalMonths(text: string, rec: Recorder): number | null {
  const path = "equity.vesting.totalMonths";
  const found = new Map<number, Span>();

  for (const p of TOTAL_PATTERNS) {
    const isMonths = p.source.includes("months");
    for (const c of allCaptures(text, p)) {
      const n = numberFromWord(c.value);
      if (n === null) continue;
      const months = isMonths ? n : n * 12;
      if (months < 1 || months > 240) continue;
      if (!found.has(months)) found.set(months, c.span);
    }
    if (found.size > 0) break;
  }

  if (found.size > 1) {
    rec.ambiguous(
      path,
      `The letter states more than one vesting duration (${[...found.keys()].map((m) => `${m} months`).join(", ")}).`,
      [...found.values()][0],
      "vesting duration",
    );
    return null;
  }
  if (found.size === 0) {
    rec.defaultField(path, null);
    return null;
  }

  const [months, at] = [...found.entries()][0];
  rec.field(path, months, 0.92, at, "vesting duration");
  return months;
}

const CLIFF_PATTERNS: readonly (readonly [RegExp, (m: string) => number | null])[] = [
  [/\bno\s+cliff\b/gi, () => 0],
  [/\b(\w+|\d{1,2})[- ]year\s+cliff\b/gi, (v) => mul12(numberFromWord(v))],
  [/\b(\d{1,2})[- ]month\s+cliff\b/gi, (v) => numberFromWord(v)],
  [/\bcliff\s+of\s+(\w+|\d{1,2})\s+months?\b/gi, (v) => numberFromWord(v)],
  [/\bcliff\s+of\s+(\w+|\d{1,2})\s+years?\b/gi, (v) => mul12(numberFromWord(v))],
  [
    /\b\d{1,3}\s*%[^.\n]{0,60}?\bvest\w*\s+(?:on|after|upon)\s+(?:the\s+)?(?:your\s+)?(?:first\s+anniversary|12[- ]month|twelve[- ]month|one[- ]year|1[- ]year|first\s+year)\b/gi,
    () => 12,
  ],
  [/\bafter\s+(\d{1,2})\s+months\s+of\s+(?:continuous\s+)?(?:service|employment)\b/gi, (v) => numberFromWord(v)],
];

function readCliffMonths(text: string, rec: Recorder): number | null {
  const path = "equity.vesting.cliffMonths";
  const found = new Map<number, Span>();

  for (const [p, convert] of CLIFF_PATTERNS) {
    for (const c of allCaptures(text, p, hasCaptureGroup(p) ? 1 : 0)) {
      const n = convert(c.value);
      if (n === null || n < 0 || n > 60) continue;
      if (!found.has(n)) found.set(n, c.span);
    }
    if (found.size > 0) break;
  }

  if (found.size > 1) {
    rec.ambiguous(
      path,
      `The letter states more than one cliff (${[...found.keys()].map((m) => `${m} months`).join(", ")}).`,
      [...found.values()][0],
      "vesting cliff",
    );
    return null;
  }
  if (found.size === 0) {
    rec.defaultField(path, null);
    return null;
  }

  const [months, at] = [...found.entries()][0];
  rec.field(path, months, 0.92, at, "vesting cliff");
  return months;
}

function readAcceleration(text: string, rec: Recorder): VestingSchedule["acceleration"] {
  const path = "equity.vesting.acceleration";

  const explicitDouble = firstMatchOf(text, [/\bdouble[- ]trigger\b/i]);
  if (explicitDouble !== null) {
    rec.field(path, "double_trigger", 0.95, explicitDouble.span, "acceleration");
    return "double_trigger";
  }

  const explicitSingle = firstMatchOf(text, [/\bsingle[- ]trigger\b/i]);
  if (explicitSingle !== null) {
    rec.field(path, "single_trigger", 0.95, explicitSingle.span, "acceleration");
    return "single_trigger";
  }

  const none = firstMatchOf(text, [
    /\bno\s+acceleration\b/i,
    /\b(?:will|shall)\s+not\s+accelerate\b/i,
    /\bacceleration\s+(?:of\s+vesting\s+)?is\s+not\s+provided\b/i,
  ]);
  if (none !== null) {
    rec.field(path, "none", 0.9, none.span, "acceleration");
    return "none";
  }

  // Described rather than named. Two conditions in one clause is a double
  // trigger; a change in control alone is a single trigger.
  const described = firstMatchOf(text, [
    /\baccelerat\w+[^.\n]{0,160}\bchange\s+(?:in|of)\s+control\b[^.\n]{0,160}/i,
    /\bchange\s+(?:in|of)\s+control\b[^.\n]{0,160}\baccelerat\w+[^.\n]{0,160}/i,
  ]);
  if (described !== null) {
    const clause = text.slice(described.span.start, described.span.end).toLowerCase();
    const hasTermination = /\btermination\b|\bterminated\b|\bgood\s+reason\b|\binvoluntar\w+\b|\bwithout\s+cause\b/.test(clause);
    const value = hasTermination ? "double_trigger" : "single_trigger";
    rec.field(path, value, hasTermination ? 0.8 : 0.72, described.span, "acceleration");
    return value;
  }

  rec.defaultField(path, "unknown");
  return "unknown";
}

/**
 * An enumerated per-year schedule such as "10% in year one, 20% in year two...".
 * Returned as fractions of the grant; buildTranches() rejects it if it does not
 * sum to 100%, since a schedule that does not add up means we misread it.
 */
function readYearlySchedule(text: string): { fractions: number[]; span: Span } | null {
  const re = /(\d{1,2}(?:\.\d+)?)\s*%[^.\n]{0,40}?(?:year|yr)\s*(?:one|two|three|four|five|1|2|3|4|5)\b/gi;
  const fractions: number[] = [];
  let first: Span | null = null;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    fractions.push(Number(m[1]) / 100);
    if (first === null) first = span(m.index, m.index + m[0].length);
    last = m.index + m[0].length;
  }
  if (fractions.length < 3 || first === null) return null;
  return { fractions, span: span(first.start, last) };
}

/**
 * Whether a pattern has a real capturing group. Testing for "(" in the source is
 * wrong - every "(?:" non-capturing group contains one.
 */
function hasCaptureGroup(re: RegExp): boolean {
  const probe = new RegExp(`${re.source}|`);
  const m = probe.exec("");
  return m !== null && m.length > 1;
}

function numberFromWord(raw: string): number | null {
  const v = squash(raw).toLowerCase();
  if (/^\d+$/.test(v)) {
    const n = Number(v);
    return Number.isSafeInteger(n) ? n : null;
  }
  return WORD_NUMBERS[v] ?? null;
}

function mul12(n: number | null): number | null {
  return n === null ? null : n * 12;
}
