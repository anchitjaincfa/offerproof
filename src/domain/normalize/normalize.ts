import { AXIS_OF, type Money } from "@/contracts/money";
import type { EquityTerms, OfferComponent, ParsedOffer } from "@/contracts/offer";
import type { NormalizedOffer } from "@/contracts/policy";
import { add, money, moneyFromDecimal, scale, sum, toUnits } from "@/domain/money/money";
import { timesCount } from "@/domain/quantity/count";

/**
 * Extra basis the caller may have that the offer letter itself does not carry.
 *
 * The employer's headline equity number is frequently quoted at the last
 * PREFERRED price. That number is a fundraising artifact, not a value a common
 * shareholder can realise, so it is never accepted as value here. A 409A (or a
 * public market price) is the only basis this module will value equity on.
 */
export interface NormalizeOptions {
  /** A 409A / common-stock fair value per share, if one is known. */
  readonly fourOhNineAPerShare?: Money | null;
  /** A last-preferred price per share, when the caller knows it separately. */
  readonly preferredPricePerShare?: Money | null;
}

export interface NormalizationNote {
  readonly code: string;
  readonly detail: string;
}

export interface NormalizeResult {
  readonly normalized: NormalizedOffer;
  readonly notes: readonly NormalizationNote[];
}

function sumAmounts(components: readonly OfferComponent[], predicate: (c: OfferComponent) => boolean): Money {
  // Reduce in a fixed order over a filtered copy so that reordering the input
  // array cannot change the result. Money addition is exact, so the sum is
  // order-independent by construction; the copy just makes that explicit.
  return sum(components.filter(predicate).flatMap((c) => (c.amount ? [c.amount] : [])));
}

/** The NEW employer's target bonus percentage, expressed 0..1. */
function resolveBonusPct(components: readonly OfferComponent[], baseSalary: Money): number {
  const bonus = components.find((c) => c.kind === "target_bonus");
  if (!bonus) return 0;
  if (bonus.percentOfBase !== null && Number.isFinite(bonus.percentOfBase)) {
    return Math.max(0, bonus.percentOfBase);
  }
  // Fall back to an absolute target bonus expressed as a share of base.
  if (bonus.amount && baseSalary.micros > 0n) {
    return Math.max(0, toUnits(bonus.amount) / toUnits(baseSalary));
  }
  return 0;
}

function equityState(
  equity: EquityTerms | null,
  opts: NormalizeOptions,
  notes: NormalizationNote[],
): { units: number | null; value: Money | null; state: NormalizedOffer["equityValueState"] } {
  if (!equity || equity.instrument === "none") {
    return { units: null, value: null, state: "none" };
  }
  if (equity.units === null && equity.quotedValue === null) {
    notes.push({
      code: "equity_present_but_unquantified",
      detail: "Equity is mentioned but neither a unit count nor a quoted value was parsed.",
    });
    return { units: null, value: null, state: "equity_value_unknown" };
  }

  const units = equity.units;

  // A 409A supplied by the caller always beats whatever the letter quoted:
  // it is the only defensible common-stock basis we have.
  if (opts.fourOhNineAPerShare && units !== null) {
    notes.push({
      code: "equity_valued_on_409a",
      detail: "Valued on the supplied 409A / common fair value per share, not on the employer's headline number.",
    });
    return { units, value: timesCount(opts.fourOhNineAPerShare, units), state: "computed" };
  }

  switch (equity.quotedBasis) {
    case "409a":
    case "public_market":
      if (equity.quotedValue) {
        return { units, value: equity.quotedValue, state: "computed" };
      }
      notes.push({
        code: "equity_basis_without_value",
        detail: `Basis "${equity.quotedBasis}" was stated but no value was parsed.`,
      });
      return { units, value: null, state: "equity_value_unknown" };

    case "preferred_price":
      // HARD PRODUCT RULE: the preferred-price headline is never value.
      notes.push({
        code: "equity_quoted_at_preferred_price",
        detail:
          "The grant was quoted at the last preferred price. A preferred share carries liquidation and " +
          "control rights that common stock does not, so that figure overstates what these units are worth. " +
          "Without a 409A or common-stock basis this grant has no defensible value.",
      });
      return { units, value: null, state: "equity_value_unknown" };

    case "unstated":
    case null:
    default:
      notes.push({
        code: "equity_basis_unstated",
        detail: "No valuation basis was stated for the grant, so no value is asserted.",
      });
      return { units, value: null, state: "equity_value_unknown" };
  }
}

/**
 * Fold a parsed offer into the three-axis normalized form the policy engine consumes.
 *
 *   recurringCash = base + fixedRecurring + base x bonusPct x attainmentPrior
 *   oneTimeCash   = sum of every B-axis component
 *
 * `attainmentPrior` is the probability-weighted share of target bonus we expect
 * to actually be paid. It belongs to the NEW employer's plan; a prior taken from
 * the candidate's current employer would silently misprice the offer.
 */
export function normalizeOffer(
  parsed: ParsedOffer,
  attainmentPrior: number,
  opts: NormalizeOptions = {},
): NormalizedOffer {
  return normalizeOfferWithNotes(parsed, attainmentPrior, opts).normalized;
}

export function normalizeOfferWithNotes(
  parsed: ParsedOffer,
  attainmentPrior: number,
  opts: NormalizeOptions = {},
): NormalizeResult {
  if (!Number.isFinite(attainmentPrior) || attainmentPrior < 0) {
    throw new RangeError("normalizeOffer(): attainmentPrior must be a finite non-negative number");
  }
  const notes: NormalizationNote[] = [];
  const components = parsed.components;

  const baseSalary = sumAmounts(components, (c) => c.kind === "base_salary");
  const fixedRecurring = sumAmounts(components, (c) => c.kind === "fixed_recurring_cash");
  const oneTimeCash = sumAmounts(components, (c) => AXIS_OF[c.kind] === "B_one_time_cash");

  const bonusPct = resolveBonusPct(components, baseSalary);
  // One rounding step, at the micro boundary, for the whole expected-bonus term.
  const expectedBonus = scale(baseSalary, bonusPct * attainmentPrior);
  const recurringCash = add(add(baseSalary, fixedRecurring), expectedBonus);

  if (baseSalary.micros === 0n) {
    notes.push({ code: "no_base_salary_parsed", detail: "No base salary component was found in the offer." });
  }
  if (bonusPct > 0 && attainmentPrior === 0) {
    notes.push({
      code: "bonus_priced_at_zero",
      detail: "A target bonus exists but the attainment prior is zero, so it contributes nothing to recurring cash.",
    });
  }

  const equity = equityState(parsed.equity, opts, notes);

  return {
    normalized: {
      recurringCash,
      oneTimeCash,
      baseSalary,
      fixedRecurring,
      bonusPct,
      attainmentPrior,
      equityUnits: equity.units,
      equityValue: equity.value,
      equityValueState: equity.state,
    },
    notes,
  };
}

/** Convenience for tests and callers building offers by hand. */
export function component(
  kind: OfferComponent["kind"],
  amount: number | string | null,
  percentOfBase: number | null = null,
  notes: string | null = null,
): OfferComponent {
  // A string comes from a document, a form, an API or the DB, and must never
  // cross a float on its way in — moneyFromDecimal parses it exactly.
  const parsed =
    amount === null ? null : typeof amount === "string" ? moneyFromDecimal(amount) : money(amount);
  return { kind, amount: parsed, percentOfBase, notes };
}
