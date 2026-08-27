/**
 * Cash components: base salary, target bonus, signing bonus, relocation.
 *
 * OfferComponentValue is a discriminated union, which makes the "never guess"
 * rule structural rather than cultural: a component the letter mentions but does
 * not pin down is emitted with mode "unknown", and there is no way to express a
 * component that has both an amount and a percentage, or neither.
 */

import type { ComponentKind } from "@/contracts/money";
import type { OfferComponent } from "@/contracts/offer";
import { encodeMoney } from "@/contracts/wire";
import type { Money } from "@/contracts/money";
import { formatUSD, toUnits } from "@/domain/money/money";

import { findPercents, firstAmountIn, type AmountMatch } from "./amounts";
import type { Recorder } from "./record";
import { allLabels, sentenceAt } from "./scan";
import { squash, type Span } from "./text";

/**
 * A stated base salary below this, with no stated period, is not safely readable
 * as an annual figure - it is just as likely a monthly or per-pay-period number.
 * Below the threshold we return "unknown" rather than pick an interpretation.
 */
const MIN_PLAUSIBLE_ANNUAL_BASE = 20_000;

const BASE_LABELS: readonly RegExp[] = [
  /\b(?:annual(?:ized)?\s+)?base\s+(?:salary|pay|rate\s+of\s+pay|compensation)\b\s*(?:will\s+be|shall\s+be|is|of|at|:)?/gi,
  /\b(?:your\s+)?(?:starting|initial|beginning)\s+(?:annual\s+)?(?:base\s+)?salary\b\s*(?:will\s+be|shall\s+be|is|of|:)?/gi,
  /\bannual\s+(?:base\s+)?compensation\b\s*(?:will\s+be|shall\s+be|is|of|:)?/gi,
  /\bSalary\s*:/gi,
  /\bBase\s*:/gi,
];

const SIGNING_LABELS: readonly RegExp[] = [
  /\bsign(?:ing|-on|\s+on)\s+bonus\b\s*(?:will\s+be|of|in\s+the\s+amount\s+of|:|is)?/gi,
  /\b(?:one-?time\s+)?(?:hiring|welcome)\s+bonus\b\s*(?:of|:|is)?/gi,
];

const RELOCATION_LABELS: readonly RegExp[] = [
  /\brelocation\s+(?:assistance|allowance|bonus|package|stipend|benefit|support|payment|reimbursement)\b\s*(?:of|up\s+to|:|is|will\s+be)?/gi,
  /\bRelocation\s*:/gi,
  /\brelocat\w+\b[^.\n]{0,30}?\b(?:up\s+to|of)\b/gi,
];

/** Bonus phrasing that is NOT an annual target bonus. */
const NOT_TARGET_BONUS = /\bsign(?:ing|-on|\s+on)\b|\bwelcome\b|\bhiring\s+bonus\b|\bretention\b|\breferral\b/i;

export interface CashResult {
  readonly components: readonly OfferComponent[];
  readonly baseSalary: Money | null;
}

export function extractCash(text: string, rec: Recorder, amounts: readonly AmountMatch[]): CashResult {
  const components: OfferComponent[] = [];

  const base = extractBase(text, rec, amounts);
  if (base.component !== null) components.push(base.component);

  const bonus = extractTargetBonus(text, rec, amounts, base.money);
  if (bonus !== null) components.push(bonus);

  const signing = extractOneTime(text, rec, amounts, SIGNING_LABELS, "signing_bonus", "signing bonus");
  if (signing !== null) components.push(signing);

  const relocation = extractOneTime(text, rec, amounts, RELOCATION_LABELS, "relocation", "relocation");
  if (relocation !== null) components.push(relocation);

  return { components, baseSalary: base.money };
}

interface Candidate {
  readonly annual: Money;
  readonly span: Span;
  readonly confidence: number;
  readonly note: string | null;
}

interface BaseResult {
  readonly component: OfferComponent | null;
  readonly money: Money | null;
}

function extractBase(text: string, rec: Recorder, amounts: readonly AmountMatch[]): BaseResult {
  const path = "components[base_salary].amount";
  const candidates: Candidate[] = [];
  let sawLabel = false;

  for (const hit of allLabels(text, BASE_LABELS, 130)) {
    sawLabel = true;
    const amt = firstAmountIn(amounts, hit.window.start, hit.window.end);
    if (amt === null) continue;

    if (amt.ambiguousPeriod) {
      rec.ambiguous(
        path,
        "Base pay is stated per pay period, and the letter does not say how many pay periods there are in a year, so it cannot be annualised.",
        amt.span,
        "base salary",
      );
      return { component: unknownComponent("base_salary", "Stated per pay period with no payroll calendar; not annualised."), money: null };
    }

    if (amt.annualized !== null) {
      candidates.push({
        annual: amt.annualized,
        span: amt.span,
        confidence: amt.periodicity === "annual" ? 0.95 : 0.9,
        note: amt.periodicity === "annual" ? null : `Annualised from a stated ${amt.periodicity} figure.`,
      });
      continue;
    }

    if (toUnits(amt.value) >= MIN_PLAUSIBLE_ANNUAL_BASE) {
      candidates.push({
        annual: amt.value,
        span: amt.span,
        confidence: 0.82,
        note: "The letter does not state a pay period; read as an annual figure.",
      });
    } else {
      rec.ambiguous(
        path,
        `Base pay is stated as ${squash(amt.raw)} with no pay period, and the amount is too small to read as an annual salary.`,
        amt.span,
        "base salary",
      );
      return {
        component: unknownComponent("base_salary", `Stated as ${squash(amt.raw)} with no pay period; too small to read as annual.`),
        money: null,
      };
    }
  }

  if (candidates.length === 0) {
    rec.defaultField(path, null);
    return {
      component: sawLabel
        ? unknownComponent("base_salary", "The letter refers to a base salary but states no figure.")
        : null,
      money: null,
    };
  }

  const distinct = dedupeByValue(candidates);
  if (distinct.length > 1) {
    rec.ambiguous(
      path,
      `The letter states more than one base salary (${distinct.map((c) => formatUSD(c.annual)).join(" and ")}); no single value can be attributed.`,
      distinct[0].span,
      "base salary",
    );
    return {
      component: unknownComponent(
        "base_salary",
        `Conflicting figures in the letter: ${distinct.map((c) => formatUSD(c.annual)).join(" and ")}.`,
      ),
      money: null,
    };
  }

  const chosen = distinct[0];
  rec.field(path, encodeMoney(chosen.annual), chosen.confidence, chosen.span, "base salary");
  return {
    component: { kind: "base_salary", value: { mode: "absolute", amount: chosen.annual }, notes: chosen.note },
    money: chosen.annual,
  };
}

function extractTargetBonus(
  text: string,
  rec: Recorder,
  amounts: readonly AmountMatch[],
  base: Money | null,
): OfferComponent | null {
  const pctPath = "components[target_bonus].percentOfBase";
  const hits: { fraction: number; span: Span }[] = [];

  for (const p of findPercents(text)) {
    const sentence = sentenceAt(text, p.span.start);
    const context = text.slice(sentence.start, sentence.end).toLowerCase();
    if (!/\bbonus\b|\bincentive\b/.test(context)) continue;
    if (NOT_TARGET_BONUS.test(context)) continue;
    if (!/\btarget\b|\beligible\b|\bup\s+to\b|\bopportunity\b/.test(context)) continue;
    // "100% of quota" is sales attainment, not a bonus target on base.
    if (/\bquota\b|\battainment\b/.test(context)) continue;
    hits.push({ fraction: p.fraction, span: p.span });
  }

  const distinctPct = [...new Map(hits.map((h) => [h.fraction, h])).values()];

  if (distinctPct.length > 1) {
    rec.ambiguous(
      pctPath,
      `The letter states more than one bonus target (${distinctPct.map((h) => `${round(h.fraction)}%`).join(", ")}); no single value can be attributed.`,
      distinctPct[0].span,
      "target bonus",
    );
    return unknownComponent(
      "target_bonus",
      `Conflicting bonus targets in the letter: ${distinctPct.map((h) => `${round(h.fraction)}%`).join(", ")}.`,
    );
  }

  if (distinctPct.length === 1) {
    const only = distinctPct[0];
    rec.field(pctPath, only.fraction, 0.9, only.span, "target bonus");
    return {
      kind: "target_bonus",
      value: { mode: "percent_of_base", percentOfBase: only.fraction },
      notes:
        base === null
          ? "Target expressed as a percentage of base; base salary is unknown, so no dollar amount is derived."
          : null,
    };
  }

  const flat = findFlatBonus(text, amounts);
  if (flat !== null) {
    rec.field("components[target_bonus].amount", encodeMoney(flat.value), 0.8, flat.span, "target bonus");
    return {
      kind: "target_bonus",
      value: { mode: "absolute", amount: flat.value },
      notes: "Target bonus stated as a flat amount rather than a percentage of base.",
    };
  }

  rec.defaultField(pctPath, null);
  return null;
}

function findFlatBonus(text: string, amounts: readonly AmountMatch[]): AmountMatch | null {
  for (const amt of amounts) {
    const sentence = sentenceAt(text, amt.span.start);
    const context = text.slice(sentence.start, sentence.end).toLowerCase();
    if (!/\bannual\s+bonus\b|\bperformance\s+bonus\b|\btarget\s+bonus\b/.test(context)) continue;
    if (NOT_TARGET_BONUS.test(context)) continue;
    return amt;
  }
  return null;
}

function extractOneTime(
  text: string,
  rec: Recorder,
  amounts: readonly AmountMatch[],
  labels: readonly RegExp[],
  kind: ComponentKind,
  label: string,
): OfferComponent | null {
  const path = `components[${kind}].amount`;
  const found = new Map<string, AmountMatch>();
  let sawLabel = false;

  for (const hit of allLabels(text, labels, 130)) {
    sawLabel = true;
    const amt = firstAmountIn(amounts, hit.window.start, hit.window.end);
    if (amt === null) continue;
    found.set(amt.value.micros.toString(), amt);
  }

  if (found.size === 0) {
    rec.defaultField(path, null);
    return sawLabel ? unknownComponent(kind, `The letter refers to a ${label} but states no amount.`) : null;
  }

  if (found.size > 1) {
    const first = [...found.values()][0];
    rec.ambiguous(
      path,
      `The letter states more than one ${label} amount (${[...found.values()].map((a) => formatUSD(a.value)).join(" and ")}); no single value can be attributed.`,
      first.span,
      label,
    );
    return unknownComponent(
      kind,
      `Conflicting ${label} amounts in the letter: ${[...found.values()].map((a) => formatUSD(a.value)).join(" and ")}.`,
    );
  }

  const amt = [...found.values()][0];
  const notes: string[] = [];
  let confidence = 0.92;

  if (amt.isCapped) {
    notes.push("Stated as a maximum, not a guaranteed payment.");
    confidence = 0.7;
  }

  // A repayment clause is attributed to this component only when the sentence
  // stating it NAMES this component. Proximity alone is not enough: a signing
  // bonus clawback sits a line away from the relocation figure in most letters,
  // and attributing it to both would put a condition on money that has none.
  const repayment = repaymentClauseFor(text, kind);
  if (repayment !== null) {
    notes.push("Subject to a repayment or clawback condition stated in the letter.");
    if (/\bpro-?rated\b/i.test(repayment)) notes.push("Repayment may be prorated.");
  }

  rec.field(path, encodeMoney(amt.value), confidence, amt.span, label);
  return {
    kind,
    value: { mode: "absolute", amount: amt.value },
    notes: notes.length === 0 ? null : notes.join(" "),
  };
}

const COMPONENT_KEYWORD: Partial<Record<ComponentKind, RegExp>> = {
  signing_bonus: /\bsign(?:ing|-on|\s+on)\s+bonus\b|\bhiring\s+bonus\b|\bwelcome\s+bonus\b/i,
  relocation: /\brelocation\b|\brelocat\w+\b/i,
  base_salary: /\bbase\s+salary\b|\bsalary\b/i,
};

const REPAYMENT_RE = /\bclaw-?back\b|\brepay\b|\brepayment\b|\brefund\b|\breimburse\s+the\s+[Cc]ompany\b/;

/** The sentence imposing a repayment obligation on this component, if any. */
function repaymentClauseFor(text: string, kind: ComponentKind): string | null {
  const keyword = COMPONENT_KEYWORD[kind];
  if (keyword === undefined) return null;
  for (const sentence of splitSentences(text)) {
    if (!REPAYMENT_RE.test(sentence)) continue;
    if (!keyword.test(sentence)) continue;
    return sentence;
  }
  return null;
}

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.;!?])\s+|\n+/).filter((s) => s.trim() !== "");
}

/** A component the letter clearly contains but does not pin down. */
function unknownComponent(kind: ComponentKind, notes: string): OfferComponent {
  return { kind, value: { mode: "unknown" }, notes };
}

function dedupeByValue(candidates: readonly Candidate[]): Candidate[] {
  const byValue = new Map<string, Candidate>();
  for (const c of candidates) {
    const key = c.annual.micros.toString();
    const existing = byValue.get(key);
    if (existing === undefined || c.confidence > existing.confidence) byValue.set(key, c);
  }
  return [...byValue.values()];
}

function round(fraction: number): number {
  return Math.round(fraction * 100);
}
