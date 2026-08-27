import { describe, expect, it } from "vitest";
import { money, toUnits } from "@/domain/money/money";
import { makeEquity, makeOffer } from "./fixtures";
import { component, normalizeOffer, normalizeOfferWithNotes, unpricedComponent } from "./normalize";

describe("normalizeOffer — recurring cash", () => {
  it("folds base + fixed recurring + expected bonus into one recurring number", () => {
    const offer = makeOffer({
      components: [
        component("base_salary", 200_000),
        component("target_bonus", null, 0.15),
        component("fixed_recurring_cash", 12_000, null, "annual car allowance"),
      ],
    });
    const n = normalizeOffer(offer, 0.8);
    // 200,000 + 12,000 + 200,000 * 0.15 * 0.8 = 236,000
    expect(n.recurringCash.micros).toBe(money(236_000).micros);
    expect(n.baseSalary.micros).toBe(money(200_000).micros);
    expect(n.fixedRecurring.micros).toBe(money(12_000).micros);
    expect(n.bonusPct).toBeCloseTo(0.15, 10);
    expect(n.attainmentPrior).toBe(0.8);
  });

  it("prices a bonus at zero when the attainment prior is zero, and says so", () => {
    const offer = makeOffer();
    const { normalized, notes } = normalizeOfferWithNotes(offer, 0);
    expect(normalized.recurringCash.micros).toBe(money(200_000).micros);
    expect(notes.map((x) => x.code)).toContain("bonus_priced_at_zero");
  });

  it("derives a bonus percentage from an absolute target bonus amount", () => {
    const offer = makeOffer({
      components: [component("base_salary", 200_000), component("target_bonus", 30_000)],
    });
    const n = normalizeOffer(offer, 1);
    expect(n.bonusPct).toBeCloseTo(0.15, 10);
    expect(n.recurringCash.micros).toBe(money(230_000).micros);
  });

  it("parses a document-sourced amount exactly, never through a float", () => {
    // A string is what comes off an offer letter, a form or the database. It must
    // reach micros without ever being a Number.
    const offer = makeOffer({
      components: [component("base_salary", "212345.67"), component("signing_bonus", "40000.005")],
    });
    const n = normalizeOffer(offer, 0);
    expect(n.baseSalary.micros).toBe(212_345_670_000n);
    expect(n.oneTimeCash.micros).toBe(40_000_005_000n);
    expect(n.recurringCash.micros).toBe(212_345_670_000n);
  });

  it("rejects a nonsensical attainment prior rather than guessing", () => {
    expect(() => normalizeOffer(makeOffer(), Number.NaN)).toThrow(RangeError);
    expect(() => normalizeOffer(makeOffer(), -0.2)).toThrow(RangeError);
  });
});

describe("normalizeOffer — one-time cash", () => {
  it("sums every B-axis component into the one-time pool", () => {
    const offer = makeOffer({
      components: [
        component("base_salary", 200_000),
        component("signing_bonus", 40_000),
        component("relocation", 15_000),
        component("forfeited_comp_buyout", 60_000),
        component("guaranteed_first_year_bonus", 25_000),
      ],
    });
    const n = normalizeOffer(offer, 1);
    expect(n.oneTimeCash.micros).toBe(money(140_000).micros);
    // A-axis components must not leak into the B pool.
    expect(n.recurringCash.micros).toBe(money(200_000).micros);
  });

  it("is invariant to the order of the components array", () => {
    const parts = [
      component("base_salary", 200_000),
      component("target_bonus", null, 0.2),
      component("signing_bonus", 40_000),
      component("relocation", 15_000),
      component("fixed_recurring_cash", 6_000),
    ];
    const forward = normalizeOffer(makeOffer({ components: parts }), 0.75);
    const backward = normalizeOffer(makeOffer({ components: [...parts].reverse() }), 0.75);
    expect(backward.recurringCash.micros).toBe(forward.recurringCash.micros);
    expect(backward.oneTimeCash.micros).toBe(forward.oneTimeCash.micros);
    expect(backward.bonusPct).toBeCloseTo(forward.bonusPct, 12);
  });
});

describe("normalizeOffer — components the letter does not price", () => {
  it("reports an unpriced recurring component instead of silently calling it zero", () => {
    // "You will be eligible for an annual bonus" with no percentage. Folding that
    // in as zero understates the offer, overstates the gap, and inflates the ask.
    const offer = makeOffer({
      components: [component("base_salary", 200_000), unpricedComponent("target_bonus", "eligible, amount unstated")],
    });
    const { normalized, completeness, notes } = normalizeOfferWithNotes(offer, 0.9);
    expect(normalized.bonusPct).toBe(0);
    expect(normalized.recurringCash.micros).toBe(money(200_000).micros);
    expect(completeness.isFullyPriced).toBe(false);
    expect(completeness.unknownComponentKinds).toEqual(["target_bonus"]);
    expect(completeness.recurringCashIsLowerBound).toBe(true);
    expect(completeness.oneTimeCashIsLowerBound).toBe(false);
    expect(notes.map((x) => x.code)).toContain("component_value_unknown:target_bonus");
    expect(notes.find((x) => x.code === "component_value_unknown:target_bonus")!.detail).toContain(
      "NOT known to be zero",
    );
  });

  it("marks the one-time pool as a lower bound when a B-axis component is unpriced", () => {
    const offer = makeOffer({
      components: [component("base_salary", 200_000), unpricedComponent("relocation")],
    });
    const { completeness } = normalizeOfferWithNotes(offer, 0.9);
    expect(completeness.oneTimeCashIsLowerBound).toBe(true);
    expect(completeness.recurringCashIsLowerBound).toBe(false);
  });

  it("reports a fully priced offer as fully priced", () => {
    const { completeness } = normalizeOfferWithNotes(makeOffer(), 0.9);
    expect(completeness.isFullyPriced).toBe(true);
    expect(completeness.unknownComponentKinds).toHaveLength(0);
  });

  it("deduplicates and sorts the unpriced kinds so ordering is never load-bearing", () => {
    const parts = [
      component("base_salary", 200_000),
      unpricedComponent("relocation"),
      unpricedComponent("target_bonus"),
      unpricedComponent("relocation"),
    ];
    const forward = normalizeOfferWithNotes(makeOffer({ components: parts }), 0.9).completeness;
    const backward = normalizeOfferWithNotes(makeOffer({ components: [...parts].reverse() }), 0.9).completeness;
    expect([...forward.unknownComponentKinds]).toEqual(["relocation", "target_bonus"]);
    expect([...backward.unknownComponentKinds]).toEqual([...forward.unknownComponentKinds]);
  });
});

describe("normalizeOffer — equity valuation state", () => {
  it("BREAK CASE (b): equity quoted at the preferred price is NOT valued", () => {
    const offer = makeOffer({
      equity: makeEquity({ quotedValue: money(600_000), quotedBasis: "preferred_price" }),
    });
    const { normalized, notes } = normalizeOfferWithNotes(offer, 0.8);
    expect(normalized.equityValueState).toBe("equity_value_unknown");
    expect(normalized.equityValue).toBeNull();
    // The unit count survives — it is a fact. The headline value does not.
    expect(normalized.equityUnits).toBe(10_000);
    expect(notes.map((x) => x.code)).toContain("equity_quoted_at_preferred_price");
  });

  it("values equity on a supplied 409A even when the letter quoted preferred", () => {
    const offer = makeOffer({
      equity: makeEquity({ quotedValue: money(600_000), quotedBasis: "preferred_price" }),
    });
    const n = normalizeOffer(offer, 0.8, { fourOhNineAPerShare: money(18) });
    expect(n.equityValueState).toBe("computed");
    expect(toUnits(n.equityValue!)).toBeCloseTo(180_000, 6);
  });

  it("accepts a 409A or public-market basis quoted in the letter", () => {
    for (const basis of ["409a", "public_market"] as const) {
      const offer = makeOffer({ equity: makeEquity({ quotedValue: money(400_000), quotedBasis: basis }) });
      const n = normalizeOffer(offer, 0.8);
      expect(n.equityValueState).toBe("computed");
      expect(n.equityValue!.micros).toBe(money(400_000).micros);
    }
  });

  it("returns equity_value_unknown when no basis is stated", () => {
    const offer = makeOffer({ equity: makeEquity({ quotedValue: money(400_000), quotedBasis: "unstated" }) });
    expect(normalizeOffer(offer, 0.8).equityValueState).toBe("equity_value_unknown");
  });

  it("returns none when there is no equity at all", () => {
    expect(normalizeOffer(makeOffer(), 0.8).equityValueState).toBe("none");
    expect(normalizeOffer(makeOffer({ equity: makeEquity({ instrument: "none" }) }), 0.8).equityValueState).toBe("none");
  });

  it("flags equity that exists but was never quantified", () => {
    const offer = makeOffer({ equity: makeEquity({ units: null, quotedValue: null }) });
    const { normalized, notes } = normalizeOfferWithNotes(offer, 0.8);
    expect(normalized.equityValueState).toBe("equity_value_unknown");
    expect(notes.map((x) => x.code)).toContain("equity_present_but_unquantified");
  });
});
