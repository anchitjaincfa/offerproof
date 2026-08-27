import { describe, expect, it } from "vitest";
import { encodeDeep } from "@/contracts/wire";
import { money, toUnits } from "@/domain/money/money";
import { normalizeOffer } from "@/domain/normalize/normalize";
import { makeEquity, makeOffer } from "@/domain/normalize/fixtures";
import { component } from "@/domain/normalize/normalize";
import { allocate } from "./allocation";
import { CALC, CONSTRAINT } from "./constraints";
import { evidence, inputs, interval, normalized, prefs } from "./fixtures";
import { liftBaseToRecurring, pushRecurringToBase } from "./inputs";
import { decideStrategy } from "./strategy";

describe("unit discipline", () => {
  it("lifts a base-salary ceiling into the recurring domain before comparing", () => {
    const m = { bonusPct: 0.2, attainmentPrior: 0.9, fixedRecurring: money(6_000) };
    // 250,000 x 1.18 + 6,000 = 301,000
    expect(liftBaseToRecurring(money(250_000), m).micros).toBe(money(301_000).micros);
  });

  it("pushes a recurring ask back down to a requestable base, and round-trips", () => {
    const m = { bonusPct: 0.2, attainmentPrior: 0.9, fixedRecurring: money(6_000) };
    const lifted = liftBaseToRecurring(money(250_000), m);
    expect(pushRecurringToBase(lifted, m).micros).toBe(money(250_000).micros);
  });

  it("computes the opening improvement by DIVISION, not by a rounded reciprocal", () => {
    // lambda 0.65 on a gap of $83,342. gap / 0.65 and gap x (1/0.65) disagree by one
    // micro here; the reciprocal rounds first and leaks that error into the ask.
    const a = allocate(
      inputs({
        prefs: prefs({ riskPosture: "conservative", targetRecurring: money(236_000 + 83_342) }),
      }),
    );
    expect(a.targetGap.micros).toBe(money(83_342).micros);
    expect(a.openingImprovement.micros).toBe(128_218_461_538n);
  });
});

describe("BREAK CASE (a): the ask uses the NEW employer's bonus mechanics", () => {
  // Current employer pays a 10% target bonus; the new one pays 20%. Every ask
  // must be expressed through the NEW plan. The old one belongs to BATNA only.
  const decision = decideStrategy(
    inputs({
      batna: { currentEmployerBonusPct: 0.1, currentEmployerAttainmentPrior: 0.9, currentEmployerRecurring: money(220_000) },
    }),
  );

  it("compares the ceiling in the recurring domain, not against base", () => {
    // Ceiling base 250,000 lifts to 250,000 x 1.18 = 295,000 of recurring cash.
    // Naively comparing 250,000 against 236,000 of recurring cash would have
    // yielded 14,000 of headroom instead of the true 59,000.
    const a = allocate(inputs());
    expect(a.supportedRecurring!.micros).toBe(money(295_000).micros);
    expect(a.deltaA.micros).toBe(money(59_000).micros);
    expect(a.openingImprovement.micros).toBe(money(88_000).micros); // 44,000 / 0.5
  });

  it("requests a base salary derived through the new employer's factor", () => {
    // 295,000 recurring / 1.18 = 250,000 of base.
    expect(decision.requestedBaseSalary.micros).toBe(money(250_000).micros);
    expect(decision.openingAnchorRecurring.micros).toBe(money(295_000).micros);
    // The wrong answer, via the CURRENT employer's 10% x 0.9 factor, is ~270,642.
    expect(toUnits(decision.requestedBaseSalary)).not.toBeCloseTo(295_000 / 1.09, 0);
  });

  it("is bit-identical whatever the current employer's mechanics are", () => {
    const other = decideStrategy(
      inputs({ batna: { currentEmployerBonusPct: 0.45, currentEmployerRecurring: money(310_000) } }),
    );
    expect(other.requestedBaseSalary.micros).toBe(decision.requestedBaseSalary.micros);
    expect(other.openingAnchorRecurring.micros).toBe(decision.openingAnchorRecurring.micros);
    expect(other.verdict).toBe(decision.verdict);
  });
});

describe("BREAK CASE (b): preferred-price equity plus a total-comp target", () => {
  const parsed = makeOffer({
    components: [component("base_salary", 200_000), component("target_bonus", null, 0.2)],
    equity: makeEquity({ quotedValue: money(900_000), quotedBasis: "preferred_price" }),
  });
  const offer = normalizeOffer(parsed, 0.9);
  const decision = decideStrategy(inputs({ offer }));

  it("refuses to value the grant and says so", () => {
    expect(offer.equityValueState).toBe("equity_value_unknown");
    expect(decision.failures).toContain("equity_value_unknown");
    expect(decision.constraintsApplied).toContain(CONSTRAINT.EQUITY_VALUE_UNKNOWN);
  });

  it("fabricates no equity number anywhere in the decision", () => {
    for (const r of decision.componentRequests) {
      expect(r.axis).not.toBe("C_equity");
    }
    const serialized = JSON.stringify(encodeDeep(decision));
    expect(serialized.includes("900000000000")).toBe(false);
  });

  it("turns the missing basis into a must-have ask instead of a guess", () => {
    const item = decision.askLadder.find((x) => x.label === "Equity valuation basis");
    expect(item).toBeDefined();
    expect(item!.tier).toBe("must_have");
    expect(item!.detail).toContain("409A");
  });

  it("does not let an unvalued grant produce an accept", () => {
    expect(decision.verdict).not.toBe("accept");
  });
});

describe("BREAK CASE (c): the offer already exceeds the target", () => {
  const offer = normalized({ baseSalary: money(260_000), recurringCash: money(306_800) });
  const target = prefs({ targetRecurring: money(280_000) });

  it("never recommends a pay cut", () => {
    const a = allocate(inputs({ offer, prefs: target }));
    expect(a.targetGap.micros).toBe(0n);
    expect(a.openingImprovement.micros).toBe(0n);
    expect(a.deltaA.micros).toBe(0n);
    expect(a.mode).toBe("none");

    const d = decideStrategy(inputs({ offer, prefs: target }));
    expect(d.openingAnchorRecurring.micros).toBe(offer.recurringCash.micros);
    expect(d.requestedBaseSalary.micros).toBeGreaterThanOrEqual(offer.baseSalary.micros);
    expect(d.verdict).toBe("accept");
    expect(d.constraintsApplied).toContain(CONSTRAINT.NO_TARGET_GAP);
  });

  it("produces an upside path from a stated upside target, never from lambda", () => {
    const d = decideStrategy(
      inputs({
        offer,
        prefs: target,
        upside: { requested: true, userStatedTargetRecurring: money(330_000) },
      }),
    );
    expect(d.openingAnchorRecurring.micros).toBe(money(330_000).micros);
    expect(d.constraintsApplied).toContain(CONSTRAINT.UPSIDE_FROM_USER);
    expect(d.calculationIds).toContain(CALC.UPSIDE);
    // The lambda formula must not have been used to manufacture this number.
    expect(d.calculationIds).not.toContain(CALC.OPENING_IMPROVEMENT);
    expect(d.verdict).toBe("counter");
  });

  it("falls back to an evidence anchor when the user states no upside number", () => {
    const d = decideStrategy({
      ...inputs({ offer, prefs: target }),
      evidence: evidence({ baseSalary: interval(240_000, 270_000, 300_000) }),
      upside: { requested: true },
    });
    // 300,000 base x 1.18 = 354,000 recurring.
    expect(d.openingAnchorRecurring.micros).toBe(money(354_000).micros);
    expect(d.constraintsApplied).toContain(CONSTRAINT.UPSIDE_FROM_EVIDENCE);
  });

  it("says so plainly when an upside ask is wanted but nothing anchors it", () => {
    const d = decideStrategy({
      ...inputs({ offer, prefs: target }),
      evidence: evidence({ baseSalary: null }),
      upside: { requested: true },
    });
    expect(d.constraintsApplied).toContain(CONSTRAINT.UPSIDE_UNAVAILABLE);
    expect(d.openingAnchorRecurring.micros).toBe(offer.recurringCash.micros);
  });
});

describe("BREAK CASE (d): the minimum exceeds the evidence ceiling", () => {
  const offer = normalized({ baseSalary: money(250_000), bonusPct: 0, attainmentPrior: 0, recurringCash: money(250_000) });
  const p = prefs({ targetRecurring: money(400_000), minimumRecurring: money(350_000) });
  const ev = evidence({ baseSalary: interval(260_000, 280_000, 300_000) });
  const decision = decideStrategy(inputs({ offer, prefs: p, evidence: ev }));

  it("reports the failure rather than pretending the minimum is reachable", () => {
    expect(decision.failures).toContain("no_evidence_supported_counter_reaches_minimum");
    expect(decision.constraintsApplied).toContain(CONSTRAINT.MINIMUM_UNREACHABLE);
  });

  it("does NOT clamp the ask up to the minimum", () => {
    expect(decision.openingAnchorRecurring.micros).toBe(money(300_000).micros);
    expect(decision.requestedBaseSalary.micros).toBe(money(300_000).micros);
  });

  it("walks only through the named rule", () => {
    expect(decision.verdict).toBe("walk");
    expect(decision.constraintsApplied).toContain(CONSTRAINT.WALK_BELOW_MINIMUM);
  });

  it("raises the ask openly, never silently, when stretch is authorized", () => {
    const d = decideStrategy(
      inputs({ offer, prefs: prefs({ ...p, authorizeStretch: true }), evidence: ev }),
    );
    expect(d.stretchAnchor).toBe(true);
    expect(d.constraintsApplied).toContain(CONSTRAINT.STRETCH_AUTHORIZED);
    expect(d.openingAnchorRecurring.micros).toBeGreaterThanOrEqual(money(350_000).micros);
    // The honest finding survives the stretch: no comparable supports this number.
    expect(d.failures).toContain("no_evidence_supported_counter_reaches_minimum");
  });
});

describe("minimum semantics", () => {
  it("flags a minimum above the target as contradictory", () => {
    const d = decideStrategy(
      inputs({ prefs: prefs({ targetRecurring: money(280_000), minimumRecurring: money(300_000) }) }),
    );
    expect(d.failures).toContain("contradictory_inputs");
    expect(d.constraintsApplied).toContain(CONSTRAINT.MINIMUM_ABOVE_TARGET);
  });

  it("does not let one-time cash satisfy a hard recurring minimum by default", () => {
    const offer = normalized({ oneTimeCash: money(200_000) });
    const p = prefs({ targetRecurring: money(300_000), minimumRecurring: money(280_000) });
    const strict = decideStrategy(inputs({ offer, prefs: p }));
    expect(strict.constraintsApplied).toContain(CONSTRAINT.SUBSTITUTION_DISALLOWED);
    // 236,000 recurring is below the 280,000 minimum whatever the signing bonus says.
    expect(strict.verdict === "counter_hard" || strict.verdict === "walk").toBe(true);

    const permissive = decideStrategy(
      inputs({ offer, prefs: prefs({ ...p, allowSubstitution: true }) }),
    );
    expect(permissive.constraintsApplied).toContain(CONSTRAINT.SUBSTITUTION_ALLOWED);
    // 236,000 + 200,000 / 2 = 336,000 clears the minimum once substitution is allowed.
    expect(permissive.verdict).toBe("counter");
  });

  it("walks only under a named rule — never for a merely disappointing offer", () => {
    const d = decideStrategy(inputs());
    expect(d.verdict).toBe("counter");
    expect(d.constraintsApplied.filter((c) => c.startsWith("walk_rule:"))).toHaveLength(0);
  });

  it("walks on an explicit override and on a hard disqualifier", () => {
    const override = decideStrategy(inputs({ walkOverride: { reason: "candidate withdrew" } }));
    expect(override.verdict).toBe("walk");
    expect(override.constraintsApplied).toContain(CONSTRAINT.WALK_OVERRIDE);

    const dq = decideStrategy(
      inputs({ hardDisqualifiers: [{ key: "non_compete_global", detail: "worldwide, 24 months" }] }),
    );
    expect(dq.verdict).toBe("walk");
    expect(dq.constraintsApplied).toContain(`${CONSTRAINT.WALK_DISQUALIFIER}:non_compete_global`);
  });
});

describe("an offer that is not fully priced", () => {
  const completeness = {
    unknownComponentKinds: ["target_bonus"] as const,
    recurringCashIsLowerBound: true,
    oneTimeCashIsLowerBound: false,
    isFullyPriced: false,
  };

  it("names the unpriced components and says the gap is an upper bound", () => {
    const d = decideStrategy(inputs({ completeness }));
    expect(d.constraintsApplied).toContain(CONSTRAINT.OFFER_NOT_FULLY_PRICED);
    expect(d.constraintsApplied).toContain(`${CONSTRAINT.OFFER_NOT_FULLY_PRICED}:target_bonus`);
    expect(d.constraintsApplied).toContain(CONSTRAINT.RECURRING_IS_LOWER_BOUND);
    expect(d.uncertainties.join(" ")).toContain("NOT known to be zero");
    expect(d.uncertainties.join(" ")).toContain("UPPER bounds");
  });

  it("cannot accept an offer nobody has fully priced", () => {
    // No gap at all, so the ask would otherwise be an accept.
    const offer = normalized({ baseSalary: money(300_000), recurringCash: money(354_000) });
    const clean = decideStrategy(inputs({ offer }));
    expect(clean.verdict).toBe("accept");

    const murky = decideStrategy(inputs({ offer, completeness }));
    expect(murky.verdict).toBe("counter");
    const item = murky.askLadder.find((x) => x.label === "Unpriced components")!;
    expect(item).toBeDefined();
    expect(item.tier).toBe("must_have");
    expect(item.detail).toContain("target_bonus");
  });

  it("treats an absent completeness input as fully priced", () => {
    const d = decideStrategy(inputs());
    expect(d.constraintsApplied).not.toContain(CONSTRAINT.OFFER_NOT_FULLY_PRICED);
  });
});

describe("scores stay separate", () => {
  it("evidence confidence tracks the data and ignores the posture", () => {
    const thin = decideStrategy({ ...inputs(), evidence: evidence({ baseSalary: interval(210_000, 232_000, 250_000, { n: 3, mappingConfidence: 0.4 }) }) });
    const thick = decideStrategy(inputs());
    expect(thin.evidenceConfidence).toBeLessThan(thick.evidenceConfidence);

    const assertive = decideStrategy(inputs({ prefs: prefs({ riskPosture: "assertive" }) }));
    expect(assertive.evidenceConfidence).toBe(thick.evidenceConfidence);
  });

  it("policy aggressiveness tracks the posture and ignores the data", () => {
    const balanced = decideStrategy(inputs());
    const assertive = decideStrategy(inputs({ prefs: prefs({ riskPosture: "assertive" }) }));
    const conservative = decideStrategy(inputs({ prefs: prefs({ riskPosture: "conservative" }) }));
    expect(assertive.policyAggressiveness).toBeGreaterThan(balanced.policyAggressiveness);
    expect(conservative.policyAggressiveness).toBeLessThan(balanced.policyAggressiveness);

    const thin = decideStrategy({ ...inputs(), evidence: evidence({ baseSalary: interval(210_000, 232_000, 250_000, { n: 1, mappingConfidence: 0.1 }) }) });
    expect(thin.policyAggressiveness).toBe(balanced.policyAggressiveness);
  });

  it("reports zero evidence confidence when there is no evidence", () => {
    const d = decideStrategy({ ...inputs(), evidence: evidence({ baseSalary: null }) });
    expect(d.evidenceConfidence).toBe(0);
    expect(d.constraintsApplied).toContain(CONSTRAINT.RECURRING_CEILING_ABSENT);
  });
});

describe("axis routing", () => {
  it("routes residual from a capped base into one-time cash, absolutely not as a delta", () => {
    const d = decideStrategy({
      ...inputs(),
      evidence: evidence({ oneTimeCash: interval(20_000, 60_000, 120_000) }),
      offer: normalized({ oneTimeCash: money(20_000) }),
    });
    const b = d.componentRequests.find((r) => r.axis === "B_one_time_cash")!;
    expect(b).toBeDefined();
    // Residual 29,000/yr x 2 bridge years = 58,000 on top of the 20,000 offered.
    expect(b.delta.micros).toBe(money(58_000).micros);
    expect(b.absoluteAsk.micros).toBe(money(78_000).micros);
    expect(d.failures).not.toContain("unallocated_opening_gap");
  });

  it("skips the equity axis entirely when no labelled NPV conversion exists", () => {
    const d = decideStrategy(inputs());
    expect(d.constraintsApplied).toContain(CONSTRAINT.EQUITY_CONVERSION_ABSENT);
    expect(d.componentRequests.some((r) => r.axis === "C_equity")).toBe(false);
    expect(d.failures).toContain("unallocated_opening_gap");
  });

  it("asks for equity in units when a labelled NPV conversion does exist", () => {
    const d = decideStrategy({
      ...inputs(),
      offer: normalized({ equityUnits: 5_000, equityValue: money(60_000), equityValueState: "computed" }),
      evidence: evidence({ equityNpvPerUnit: money(12) }),
    });
    const c = d.componentRequests.find((r) => r.axis === "C_equity")!;
    expect(c).toBeDefined();
    // Residual 29,000/yr x 2 = 58,000 pool / $12 per unit = 4,833 units (floored).
    expect(c.label).toContain("9,833");
    expect(c.absoluteAsk.micros).toBe(money(9_833 * 12).micros);
    expect(c.absoluteAsk.micros).toBeGreaterThan(money(5_000 * 12).micros);
  });
});
