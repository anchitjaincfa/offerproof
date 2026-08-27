/**
 * Sales-role terms: quota, ramp, draw, accelerators.
 *
 * ParsedOffer has no dedicated slot for these, so they are surfaced three ways:
 * as OfferFields under a "sales.*" path, as notes on the components they modify,
 * and as Findings. The modelling decision that matters:
 *
 *   A RECOVERABLE draw is an ADVANCE, not compensation. It is repaid out of
 *   future commission. It must never become a component, because adding it would
 *   inflate the offer by money the candidate does not get to keep. A
 *   NON-RECOVERABLE draw is guaranteed money and does become a component.
 *   When the letter does not say which it is, we say so and add nothing.
 */

import type { OfferComponent } from "@/contracts/offer";
import { encodeMoney } from "@/contracts/wire";
import type { Money } from "@/contracts/money";
import { cmp, divideBy, formatUSD, scale, sub, toUnits } from "@/domain/money/money";

import { firstAmountIn, type AmountMatch } from "./amounts";
import type { Recorder } from "./record";
import { allCaptures, allLabels, contextAround, firstCapture, firstMatchOf } from "./scan";
import type { Span } from "./text";

const QUOTA_LABELS: readonly RegExp[] = [
  /\b(?:annual\s+)?(?:sales\s+)?quota\s*(?:of|is|will\s+be|shall\s+be|:)?/gi,
  /\b(?:annual\s+)?(?:sales\s+)?target\s*(?:of|is|:)?\s*(?=\$)/gi,
];

const VARIABLE_LABELS: readonly RegExp[] = [
  /\btarget\s+(?:variable\s+compensation|variable\s+pay|commission|commissions|incentive\s+compensation)\s*(?:of|is|:|will\s+be)?/gi,
  /\bvariable\s+(?:compensation|pay)\s+(?:target\s+)?(?:of|at|is|:)?/gi,
  /\bcommission\s+target\s*(?:of|is|:)?/gi,
];

const OTE_LABELS: readonly RegExp[] = [
  /\bon-?target\s+earnings\s*(?:\(OTE\))?\s*(?:of|is|:|will\s+be)?/gi,
  /\bOTE\s*(?:of|is|:)?/gi,
  /\btotal\s+target\s+compensation\s*(?:of|is|:)?/gi,
];

const DRAW_LABELS: readonly RegExp[] = [
  /\b(?:monthly\s+)?draw\s*(?:of|is|:|will\s+be|in\s+the\s+amount\s+of)?/gi,
  /\bdraw\s+against\s+commission\s*(?:of|:)?/gi,
];

/** Letters spell small numbers out as often as they use digits. */
const COUNT = String.raw`\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|eighteen`;

const RAMP_PATTERNS: readonly RegExp[] = [
  new RegExp(String.raw`\bramp(?:-?up)?\s+period\s+of\s+(${COUNT})\s+months?\b`, "gi"),
  new RegExp(String.raw`\b(${COUNT})[- ]month\s+ramp(?:-?up)?\b`, "gi"),
  new RegExp(String.raw`\bramp(?:-?up)?\s+(?:of|over)\s+(${COUNT})\s+months?\b`, "gi"),
];

const ACCELERATOR_PATTERNS: readonly RegExp[] = [
  /\baccelerat\w+[^.\n]{0,80}?(\d{1,2}(?:\.\d+)?)\s*x\b/gi,
  /\b(\d{1,2}(?:\.\d+)?)\s*x\s+(?:the\s+)?(?:commission\s+)?rate[^.\n]{0,60}?\baccelerat\w+/gi,
  /\babove\s+\d{1,3}\s*%\s+of\s+quota[^.\n]{0,60}?(\d{1,2}(?:\.\d+)?)\s*x\b/gi,
];

export interface SalesResult {
  /** Components derived from sales terms; may be empty. */
  readonly components: readonly OfferComponent[];
  readonly isSalesRole: boolean;
  readonly quota: Money | null;
  readonly targetVariable: Money | null;
  readonly rampMonths: number | null;
  readonly drawMonthly: Money | null;
  readonly drawRecoverable: boolean | null;
  readonly drawMonths: number | null;
  readonly acceleratorMultiple: number | null;
  readonly notes: readonly string[];
}

const NOT_SALES: SalesResult = {
  components: [],
  isSalesRole: false,
  quota: null,
  targetVariable: null,
  rampMonths: null,
  drawMonthly: null,
  drawRecoverable: null,
  drawMonths: null,
  acceleratorMultiple: null,
  notes: [],
};

export function extractSales(
  text: string,
  rec: Recorder,
  amounts: readonly AmountMatch[],
  base: Money | null,
): SalesResult {
  // A monetary draw counts on its own. Without it a letter that offers a draw but
  // never says whether it is recoverable would be skipped entirely, and silently
  // skipping the case is the one outcome worse than reporting it as unknown.
  const isSalesRole =
    /\bquota\b|\bcommission\b|\bon-?target\s+earnings\b|\bOTE\b|\bdraw\s+against\b|\baccelerator\b/i.test(text) ||
    /\bdraw\b[^.\n]{0,40}\$/i.test(text);
  if (!isSalesRole) return NOT_SALES;

  const notes: string[] = [];
  const components: OfferComponent[] = [];

  const quota = amountForLabels(text, rec, amounts, QUOTA_LABELS, "sales.annualQuota", "annual quota", true);
  const targetVariable = amountForLabels(
    text,
    rec,
    amounts,
    VARIABLE_LABELS,
    "sales.targetVariable",
    "target variable compensation",
    true,
  );
  const ote = amountForLabels(text, rec, amounts, OTE_LABELS, "sales.onTargetEarnings", "on-target earnings", true);
  const rampMonths = readRamp(text, rec);
  const draw = readDraw(text, rec, amounts);
  const accelerator = readAccelerator(text, rec);

  // Target variable compensation is recurring, attainment-weighted pay. It maps
  // to target_bonus so the recurring axis sees it; the quota and ramp go into
  // notes because they change how likely that target is, not what it is.
  const variable = targetVariable ?? deriveVariableFromOte(ote, base);
  if (variable !== null) {
    const detail: string[] = [];
    if (quota !== null) detail.push(`Commission target is against an annual quota of ${fmt(quota)}.`);
    if (rampMonths !== null) {
      detail.push(`A ${rampMonths}-month ramp applies, so first-year attainment is not comparable to steady state.`);
    }
    if (accelerator !== null) detail.push(`Accelerators of ${accelerator}x apply above quota.`);
    if (targetVariable === null) {
      detail.push("Derived by subtracting base salary from stated on-target earnings.");
    }
    if (base !== null) {
      detail.push(`That is ${Math.round((toUnits(variable) / toUnits(base)) * 100)}% of base salary.`);
    }
    components.push({
      kind: "target_bonus",
      value: { mode: "absolute", amount: variable },
      notes: detail.length === 0 ? null : detail.join(" "),
    });
  }

  if (draw.monthly !== null && draw.recoverable === false && draw.months !== null) {
    const guaranteed = scale(draw.monthly, draw.months);
    components.push({
      kind: "guaranteed_first_year_bonus",
      value: { mode: "absolute", amount: guaranteed },
      notes: `Non-recoverable draw of ${fmt(draw.monthly)} per month for ${draw.months} months; not repaid out of later commission.`,
    });
    rec.field("sales.guaranteedDraw", encodeMoney(guaranteed), 0.85, null, "guaranteed draw");
  } else if (draw.monthly !== null && draw.recoverable === true) {
    notes.push(
      `The ${fmt(draw.monthly)} monthly draw is recoverable: it is an advance repaid out of future commission, so it is not counted as additional compensation.`,
    );
  } else if (draw.monthly !== null && draw.recoverable === null) {
    notes.push(
      `The letter states a ${fmt(draw.monthly)} monthly draw but does not say whether it is recoverable. A recoverable draw is an advance, not extra pay, so no value is attributed to it.`,
    );
  }

  if (quota !== null && targetVariable === null && ote === null) {
    notes.push("A quota is stated but the commission target it pays out is not, so variable pay cannot be valued.");
  }

  return {
    components,
    isSalesRole: true,
    quota,
    targetVariable: variable,
    rampMonths,
    drawMonthly: draw.monthly,
    drawRecoverable: draw.recoverable,
    drawMonths: draw.months,
    acceleratorMultiple: accelerator,
    notes,
  };
}

function amountForLabels(
  text: string,
  rec: Recorder,
  amounts: readonly AmountMatch[],
  labels: readonly RegExp[],
  path: string,
  label: string,
  annualise: boolean,
): Money | null {
  const found = new Map<string, { amt: AmountMatch }>();

  for (const hit of allLabels(text, labels, 120)) {
    const amt = firstAmountIn(amounts, hit.window.start, hit.window.end);
    if (amt === null) continue;
    const value = annualise ? (amt.annualized ?? amt.value) : amt.value;
    found.set(value.micros.toString(), { amt });
  }

  if (found.size === 0) {
    rec.defaultField(path, null);
    return null;
  }
  if (found.size > 1) {
    const first = [...found.values()][0];
    rec.ambiguous(path, `The letter states more than one ${label}; no single value can be attributed.`, first.amt.span, label);
    return null;
  }

  const { amt } = [...found.values()][0];
  const value = annualise ? (amt.annualized ?? amt.value) : amt.value;
  rec.field(path, encodeMoney(value), 0.85, amt.span, label);
  return value;
}

function readRamp(text: string, rec: Recorder): number | null {
  for (const p of RAMP_PATTERNS) {
    const hit = firstCapture(text, p);
    if (hit === null) continue;
    const n = countFromWord(hit.value);
    if (n === null || n < 1 || n > 24) continue;
    rec.field("sales.rampMonths", n, 0.88, hit.span, "ramp period");
    return n;
  }
  rec.defaultField("sales.rampMonths", null);
  return null;
}

interface DrawResult {
  readonly monthly: Money | null;
  readonly recoverable: boolean | null;
  readonly months: number | null;
}

function readDraw(text: string, rec: Recorder, amounts: readonly AmountMatch[]): DrawResult {
  let drawSpan: Span | null = null;
  let monthly: Money | null = null;

  for (const hit of allLabels(text, DRAW_LABELS, 110)) {
    const amt = firstAmountIn(amounts, hit.window.start, hit.window.end);
    if (amt === null) continue;
    // A draw is a monthly figure by convention, but only a STATED cadence is used.
    if (amt.periodicity === "monthly") {
      monthly = amt.value;
    } else if (amt.periodicity === "unstated") {
      monthly = amt.value;
    } else if (amt.annualized !== null) {
      monthly = divideBy(amt.annualized, 12);
    }
    drawSpan = amt.span;
    break;
  }

  if (monthly === null) {
    rec.defaultField("sales.drawMonthly", null);
    rec.defaultField("sales.drawRecoverable", null);
    return { monthly: null, recoverable: null, months: null };
  }

  rec.field("sales.drawMonthly", encodeMoney(monthly), 0.85, drawSpan, "monthly draw");

  const context = drawSpan === null ? text.toLowerCase() : contextAround(text, drawSpan.start, 260, 320);
  let recoverable: boolean | null = null;
  if (/\bnon-?recoverable\b|\bnot\s+recoverable\b|\bnon-?refundable\b|\bguaranteed\s+draw\b/.test(context)) {
    recoverable = false;
  } else if (/\brecoverable\b|\brecouped?\b|\brepaid\s+(?:out\s+of|from)\b|\boffset\s+against\s+future\s+commission/.test(context)) {
    recoverable = true;
  }

  if (recoverable === null) {
    rec.ambiguous(
      "sales.drawRecoverable",
      "The letter does not say whether the draw is recoverable. A recoverable draw is an advance repaid from later commission, not additional pay.",
      drawSpan,
      "draw recoverability",
    );
  } else {
    rec.field("sales.drawRecoverable", recoverable, 0.88, drawSpan, "draw recoverability");
  }

  const monthsHit =
    firstCapture(text, new RegExp(String.raw`\bdraw[^.\n]{0,90}?\bfor\s+(?:the\s+)?(?:first\s+)?(${COUNT})\s+months?\b`, "gi")) ??
    firstCapture(text, new RegExp(String.raw`\bfirst\s+(${COUNT})\s+months[^.\n]{0,70}?\bdraw\b`, "gi"));
  const months = monthsHit === null ? null : countFromWord(monthsHit.value);
  if (months !== null && months > 0 && months <= 24) {
    rec.field("sales.drawMonths", months, 0.85, monthsHit?.span ?? null, "draw duration");
    return { monthly, recoverable, months };
  }

  rec.defaultField("sales.drawMonths", null);
  return { monthly, recoverable, months: null };
}

function readAccelerator(text: string, rec: Recorder): number | null {
  for (const p of ACCELERATOR_PATTERNS) {
    for (const hit of allCaptures(text, p)) {
      const n = Number(hit.value);
      if (!Number.isFinite(n) || n <= 1 || n > 10) continue;
      rec.field("sales.acceleratorMultiple", n, 0.8, hit.span, "accelerator");
      return n;
    }
  }
  const mentioned = firstMatchOf(text, [/\baccelerat(?:or|ors)\b/i]);
  if (mentioned !== null) {
    rec.ambiguous(
      "sales.acceleratorMultiple",
      "Accelerators are mentioned but no multiple is stated.",
      mentioned.span,
      "accelerator",
    );
    return null;
  }
  rec.defaultField("sales.acceleratorMultiple", null);
  return null;
}

/**
 * OTE minus base is the variable component, when both are known. Computed as a
 * bigint subtraction rather than a scale by a float ratio, so no rounding is
 * introduced by the derivation itself.
 */
function deriveVariableFromOte(ote: Money | null, base: Money | null): Money | null {
  if (ote === null || base === null) return null;
  if (cmp(ote, base) <= 0) return null;
  return sub(ote, base);
}

const WORD_COUNTS: Readonly<Record<string, number>> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, eighteen: 18,
};

function countFromWord(raw: string): number | null {
  const v = raw.trim().toLowerCase();
  if (/^\d+$/.test(v)) {
    const n = Number(v);
    return Number.isSafeInteger(n) ? n : null;
  }
  return WORD_COUNTS[v] ?? null;
}

function fmt(m: Money): string {
  return formatUSD(m);
}
