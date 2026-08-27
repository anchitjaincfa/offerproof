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
import { DEFAULT_EQUITY_UPLIFT, decideStrategy } from "./strategy";
import { VERDICT_RULES } from "./verdict-rules";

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

describe("request units", () => {
  const d = decideStrategy({
    ...inputs(),
    offer: normalized({ oneTimeCash: money(20_000), equityUnits: 5_000 }),
    evidence: evidence({ oneTimeCash: interval(20_000, 60_000, 120_000), equityNpvPerUnit: money(12) }),
  });

  it("ships recurring cash and base salary as SEPARATE requests in different units", () => {
    const recurring = d.componentRequests.find((r) => r.unit === "recurring_cash")!;
    const base = d.componentRequests.find((r) => r.unit === "base_salary")!;
    expect(recurring).toBeDefined();
    expect(base).toBeDefined();
    expect(recurring.axis).toBe("A_recurring_cash");
    expect(base.axis).toBe("A_recurring_cash");
    // 295,000 of recurring cash is 250,000 of base under a 1.18 factor. Rendering
    // either number under the other label is the bug this field exists to prevent.
    expect(recurring.absoluteAsk.micros).toBe(money(295_000).micros);
    expect(base.absoluteAsk.micros).toBe(money(250_000).micros);
    expect(base.absoluteAsk.micros).not.toBe(recurring.absoluteAsk.micros);
    expect(base.rationale).toContain("NEW employer");
  });

  it("tags one-time cash and equity with their own units", () => {
    expect(d.componentRequests.find((r) => r.unit === "one_time_cash")!.axis).toBe("B_one_time_cash");
    const c = d.componentRequests.find((r) => r.unit === "equity_units")!;
    expect(c.axis).toBe("C_equity");
    expect(c.label).toContain("units total");
  });
});

describe("verdict rules", () => {
  it("names R-05 on an accept", () => {
    const offer = normalized({ baseSalary: money(300_000), recurringCash: money(354_000) });
    const d = decideStrategy(inputs({ offer }));
    expect(d.verdict).toBe("accept");
    expect(d.verdictRule).toEqual(VERDICT_RULES.ACCEPT_AT_OR_ABOVE_TARGET);
    expect(d.verdictRule.id).toBe("R-05");
  });

  it("names R-04 on an ordinary counter", () => {
    const d = decideStrategy(inputs());
    expect(d.verdictRule.id).toBe("R-04");
  });

  it("names R-01 when there is no path to the minimum, and R-10 when only a stretch reaches it", () => {
    const offer = normalized({ baseSalary: money(250_000), bonusPct: 0, attainmentPrior: 0, recurringCash: money(250_000) });
    const p = prefs({ targetRecurring: money(400_000), minimumRecurring: money(350_000) });
    const ev = evidence({ baseSalary: interval(260_000, 280_000, 300_000) });

    const noPath = decideStrategy(inputs({ offer, prefs: p, evidence: ev }));
    expect(noPath.verdict).toBe("walk");
    expect(noPath.verdictRule.id).toBe("R-01");

    // Authorizing a stretch creates a path. It is not an evidence-backed one, and
    // the failure still says so — but it is not a walk. R-03 asserts that market
    // evidence reaches the floor, which here it does not, so the verdict is named
    // by R-10 instead of borrowing R-03's language.
    const withStretch = decideStrategy(
      inputs({ offer, prefs: prefs({ ...p, authorizeStretch: true }), evidence: ev }),
    );
    expect(withStretch.verdict).toBe("counter_hard");
    expect(withStretch.verdictRule.id).toBe("R-10");
    expect(withStretch.failures).toContain("no_evidence_supported_counter_reaches_minimum");
  });

  it("names R-03 only when the EVIDENCE-supported counter reaches the minimum", () => {
    // Ceiling $300k, minimum $290k: the counter reaches the floor on comparables
    // alone, which is the one case R-03's wording is true of.
    const offer = normalized({ baseSalary: money(250_000), bonusPct: 0, attainmentPrior: 0, recurringCash: money(250_000) });
    const d = decideStrategy(
      inputs({
        offer,
        prefs: prefs({ targetRecurring: money(400_000), minimumRecurring: money(290_000) }),
        evidence: evidence({ baseSalary: interval(260_000, 280_000, 300_000) }),
      }),
    );
    expect(d.verdict).toBe("counter_hard");
    expect(d.verdictRule.id).toBe("R-03");
    expect(d.failures).not.toContain("no_evidence_supported_counter_reaches_minimum");
  });

  it("names R-00 and R-02 on the two non-numeric walks", () => {
    expect(decideStrategy(inputs({ walkOverride: { reason: "withdrew" } })).verdictRule.id).toBe("R-00");
    expect(
      decideStrategy(inputs({ hardDisqualifiers: [{ key: "k", detail: "d" }] })).verdictRule.id,
    ).toBe("R-02");
  });

  it("names R-07 and R-08 when the counter is a request for missing information", () => {
    const offer = normalized({ baseSalary: money(300_000), recurringCash: money(354_000) });
    const unpriced = decideStrategy(
      inputs({
        offer,
        completeness: {
          unknownComponentKinds: ["target_bonus"],
          recurringCashIsLowerBound: true,
          oneTimeCashIsLowerBound: false,
          isFullyPriced: false,
        },
      }),
    );
    expect(unpriced.verdictRule.id).toBe("R-07");

    const noBasis = decideStrategy(
      inputs({ offer: { ...offer, equityUnits: 1_000, equityValueState: "equity_value_unknown" } }),
    );
    expect(noBasis.verdictRule.id).toBe("R-08");
  });
});

describe("evidence interval travels with the decision", () => {
  it("carries the band the ask was reasoned against", () => {
    const band = interval(210_000, 232_000, 250_000);
    const d = decideStrategy({ ...inputs(), evidence: evidence({ baseSalary: band }) });
    expect(d.evidenceInterval).not.toBeNull();
    expect(d.evidenceInterval!.p75.micros).toBe(money(250_000).micros);
    expect(d.evidenceInterval!.n).toBe(band.n);
  });

  it("is null when nothing anchored the ask", () => {
    const d = decideStrategy({ ...inputs(), evidence: evidence({ baseSalary: null }) });
    expect(d.evidenceInterval).toBeNull();
  });
});

describe("equity uplift", () => {
  // No cash gap, so nothing routes to equity from the allocation. The C-axis ask
  // then comes entirely from the published per-policy uplift.
  const offer = normalized({ baseSalary: money(300_000), recurringCash: money(354_000), equityUnits: 5_000 });
  const ev = evidence({ equityNpvPerUnit: money(12) });

  it("applies the published default and says the user did not choose it", () => {
    const d = decideStrategy(inputs({ offer, evidence: ev }));
    const c = d.componentRequests.find((r) => r.unit === "equity_units")!;
    expect(DEFAULT_EQUITY_UPLIFT.balanced).toBe(0.2);
    expect(c.label).toContain("6,000"); // 5,000 + 20%
    expect(d.constraintsApplied).toContain(CONSTRAINT.EQUITY_UPLIFT_DEFAULT);
    expect(d.uncertainties.join(" ")).toContain("did not choose");
  });

  it("prefers a user-supplied table and does not claim a default", () => {
    const d = decideStrategy(
      inputs({
        offer,
        evidence: ev,
        prefs: prefs({ equityUpliftByPolicy: { conservative: 0.05, balanced: 0.5, assertive: 0.6 } }),
      }),
    );
    expect(d.componentRequests.find((r) => r.unit === "equity_units")!.label).toContain("7,500");
    expect(d.constraintsApplied).toContain(CONSTRAINT.EQUITY_UPLIFT_FROM_PREFS);
    expect(d.constraintsApplied).not.toContain(CONSTRAINT.EQUITY_UPLIFT_DEFAULT);
  });

  it("scales with the risk posture", () => {
    const ask = (riskPosture: "conservative" | "balanced" | "assertive") =>
      decideStrategy(inputs({ offer, evidence: ev, prefs: prefs({ riskPosture }) })).componentRequests.find(
        (r) => r.unit === "equity_units",
      )!.absoluteAsk.micros;
    expect(ask("balanced")).toBeGreaterThan(ask("conservative"));
    expect(ask("assertive")).toBeGreaterThan(ask("balanced"));
  });
});

describe("one-time minimum", () => {
  const offer = normalized({ oneTimeCash: money(20_000) });

  it("reports an unreachable one-time floor rather than clamping to it", () => {
    const d = decideStrategy(inputs({ offer, prefs: prefs({ minimumOneTime: money(100_000) }) }));
    expect(d.failures).toContain("no_evidence_supported_counter_reaches_minimum");
    expect(d.constraintsApplied).toContain(CONSTRAINT.ONE_TIME_MINIMUM_UNREACHED);
    const b = d.componentRequests.find((r) => r.unit === "one_time_cash");
    expect(b === undefined || b.absoluteAsk.micros < money(100_000).micros).toBe(true);
    expect(d.verdict).toBe("walk");
    expect(d.verdictRule.id).toBe("R-01");
  });

  it("raises to the floor openly when stretch is authorized", () => {
    const d = decideStrategy(
      inputs({ offer, prefs: prefs({ minimumOneTime: money(100_000), authorizeStretch: true }) }),
    );
    expect(d.constraintsApplied).toContain(CONSTRAINT.ONE_TIME_MINIMUM_RAISED);
    expect(d.componentRequests.find((r) => r.unit === "one_time_cash")!.absoluteAsk.micros).toBe(
      money(100_000).micros,
    );
    expect(d.stretchAnchor).toBe(true);
    expect(d.verdict).toBe("counter_hard");
  });
});

describe("non-monetary ladder items", () => {
  it("carries asks that belong to no axis at all", () => {
    const d = decideStrategy(inputs());
    const nonMonetary = d.askLadder.filter((x) => x.axis === null);
    expect(nonMonetary.length).toBeGreaterThan(0);
    expect(nonMonetary.map((x) => x.label)).toContain("Severance floor");
    expect(nonMonetary.map((x) => x.label)).toContain("Bonus terms in writing");
  });

  it("sorts non-monetary items last within their tier", () => {
    const d = decideStrategy(inputs());
    const shouldHave = d.askLadder.filter((x) => x.tier === "should_have");
    const firstNull = shouldHave.findIndex((x) => x.axis === null);
    if (firstNull !== -1) {
      expect(shouldHave.slice(firstNull).every((x) => x.axis === null)).toBe(true);
    }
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

// ---------------------------------------------------------------------------
// Regressions from the adversarial review. Each one is a concrete repro of an
// output the engine used to produce that it could not defend.
// ---------------------------------------------------------------------------

describe("REGRESSION 1: a minimum is handled independently of a target", () => {
  // Offer $100k recurring, NO target, minimum $110k, supported recurring ceiling
  // $120k, no upside request, stretch NOT authorized. The evidence plainly
  // supports a $110k-$120k counter, so telling this user to walk is indefensible.
  const offer = normalized({
    baseSalary: money(100_000),
    bonusPct: 0,
    attainmentPrior: 0,
    recurringCash: money(100_000),
  });
  const p = prefs({ targetRecurring: null, minimumRecurring: money(110_000) });
  const ev = evidence({ baseSalary: interval(100_000, 110_000, 120_000) });
  const d = decideStrategy(inputs({ offer, prefs: p, evidence: ev }));

  it("counters at the minimum instead of walking away from a winnable offer", () => {
    expect(d.verdict).toBe("counter_hard");
    expect(d.verdictRule.id).toBe("R-03");
    expect(d.openingAnchorRecurring.micros).toBe(money(110_000).micros);
    expect(d.componentRequests.find((r) => r.unit === "recurring_cash")!.absoluteAsk.micros).toBe(
      money(110_000).micros,
    );
  });

  it("treats a floor at or below the ceiling as evidence-supported, not a stretch", () => {
    expect(d.stretchAnchor).toBe(false);
    expect(d.constraintsApplied).toContain(CONSTRAINT.MINIMUM_FLOOR_SUPPORTED);
    expect(d.calculationIds).toContain(CALC.MINIMUM_FLOOR);
    expect(d.failures).not.toContain("no_evidence_supported_counter_reaches_minimum");
  });

  it("does not relabel the same $110k ask as a stretch when stretch is authorized", () => {
    const withStretch = decideStrategy(
      inputs({ offer, prefs: prefs({ ...p, authorizeStretch: true }), evidence: ev }),
    );
    expect(withStretch.openingAnchorRecurring.micros).toBe(money(110_000).micros);
    expect(withStretch.stretchAnchor).toBe(false);
    expect(withStretch.constraintsApplied).not.toContain(CONSTRAINT.MINIMUM_RAISED_ASK);
  });

  it("seeds the SAME floor on the one-time axis from a one-time minimum alone", () => {
    // Supported one-time headroom used to be reachable only when a recurring
    // residual happened to spill into axis B.
    const offerB = normalized({ oneTimeCash: money(100_000) });
    const d2 = decideStrategy(
      inputs({
        offer: offerB,
        prefs: prefs({ targetRecurring: null, minimumOneTime: money(110_000) }),
        evidence: evidence({ oneTimeCash: interval(100_000, 110_000, 120_000) }),
      }),
    );
    expect(d2.verdict).toBe("counter_hard");
    expect(d2.componentRequests.find((r) => r.unit === "one_time_cash")!.absoluteAsk.micros).toBe(
      money(110_000).micros,
    );
    expect(d2.stretchAnchor).toBe(false);
    expect(d2.constraintsApplied).toContain(CONSTRAINT.ONE_TIME_MINIMUM_FLOOR_SUPPORTED);
    expect(d2.constraintsApplied).not.toContain(CONSTRAINT.ONE_TIME_MINIMUM_UNREACHED);
  });
});

describe("REGRESSION 2: evidence support is certified PER AXIS", () => {
  // Offer $100k, target $120k, balanced, NO recurring evidence. The allocation
  // invents a $140k recurring ask from target/lambda. One-time evidence with zero
  // headroom used to flip a global `hasAnyEvidence` flag and certify it.
  const offer = normalized({
    baseSalary: money(100_000),
    bonusPct: 0,
    attainmentPrior: 0,
    recurringCash: money(100_000),
  });
  const p = prefs({ targetRecurring: money(120_000), minimumRecurring: money(115_000) });

  const withUselessOneTimeEvidence = decideStrategy(
    inputs({
      offer,
      prefs: p,
      evidence: evidence({ baseSalary: null, oneTimeCash: interval(0, 0, 0) }),
    }),
  );
  const withNoEvidenceAtAll = decideStrategy(
    inputs({ offer, prefs: p, evidence: evidence({ baseSalary: null }) }),
  );

  it("does not let one-time evidence certify an unbounded recurring ask", () => {
    expect(withUselessOneTimeEvidence.openingAnchorRecurring.micros).toBe(money(140_000).micros);
    expect(withUselessOneTimeEvidence.constraintsApplied).toContain(CONSTRAINT.RECURRING_CEILING_ABSENT);
    expect(withUselessOneTimeEvidence.failures).toContain("no_evidence_supported_counter_reaches_minimum");
    expect(withUselessOneTimeEvidence.constraintsApplied).toContain(CONSTRAINT.MINIMUM_UNREACHABLE);
  });

  it("reaches the same finding with or without the irrelevant one-time interval", () => {
    expect(withNoEvidenceAtAll.failures).toContain("no_evidence_supported_counter_reaches_minimum");
    expect(withUselessOneTimeEvidence.failures).toEqual(withNoEvidenceAtAll.failures);
  });

  it("still certifies the minimum when the RECURRING axis itself is supported", () => {
    const supported = decideStrategy(
      inputs({ offer, prefs: p, evidence: evidence({ baseSalary: interval(110_000, 115_000, 120_000) }) }),
    );
    expect(supported.failures).not.toContain("no_evidence_supported_counter_reaches_minimum");
  });
});

describe("REGRESSION 3: an unbounded ask gets an honest verdict rule", () => {
  // Same repro as regression 2, without a minimum. R-04 claims market evidence
  // supports asking for more; here the ask is target/lambda and nothing bounds it.
  const offer = normalized({
    baseSalary: money(100_000),
    bonusPct: 0,
    attainmentPrior: 0,
    recurringCash: money(100_000),
  });
  const p = prefs({ targetRecurring: money(120_000) });

  it("names R-09 rather than claiming comparables back the ask", () => {
    const d = decideStrategy(inputs({ offer, prefs: p, evidence: evidence({ baseSalary: null }) }));
    expect(d.verdict).toBe("counter");
    expect(d.verdictRule.id).toBe("R-09");
    expect(d.verdictRule).toEqual(VERDICT_RULES.PREFERENCE_DERIVED_COUNTER);
    expect(d.verdictRule.name).toBe("preference_derived_counter_no_market_evidence");
    expect(d.verdictRule.explanation).toContain("No market evidence");
  });

  it("keeps R-04 when the binding axis really is bounded by evidence", () => {
    const d = decideStrategy(
      inputs({ offer, prefs: p, evidence: evidence({ baseSalary: interval(110_000, 115_000, 120_000) }) }),
    );
    expect(d.verdictRule.id).toBe("R-04");
  });
});

describe("REGRESSION 4: an NPV per unit is a conversion rate, not employer headroom", () => {
  const offer = normalized({
    baseSalary: money(250_000),
    bonusPct: 0,
    attainmentPrior: 0,
    recurringCash: money(250_000),
    equityUnits: 5_000,
  });
  const p = prefs({
    targetRecurring: money(400_000),
    minimumRecurring: money(300_000),
    allowSubstitution: true,
  });
  const ev = evidence({ baseSalary: interval(240_000, 250_000, 260_000), equityNpvPerUnit: money(12) });

  it("refuses to certify a minimum on units no ceiling bounds", () => {
    const d = decideStrategy(inputs({ offer, prefs: p, evidence: ev }));
    // 48,333 units of pure residual were converted at $12 and used to clear the floor.
    expect(d.componentRequests.find((r) => r.unit === "equity_units")!.label).toContain("53,333");
    expect(d.constraintsApplied).toContain(CONSTRAINT.EQUITY_CEILING_ABSENT);
    expect(d.failures).toContain("no_evidence_supported_counter_reaches_minimum");
    expect(d.constraintsApplied).toContain(CONSTRAINT.MINIMUM_UNREACHABLE);
    expect(d.uncertainties.join(" ")).toContain("not evidence that more units are available");
  });

  it("certifies the same package once a unit ceiling actually bounds the ask", () => {
    const d = decideStrategy(
      inputs({ offer, prefs: p, evidence: { ...ev, equityUnitsCeiling: 60_000 } }),
    );
    expect(d.constraintsApplied).not.toContain(CONSTRAINT.EQUITY_CEILING_ABSENT);
    expect(d.failures).not.toContain("no_evidence_supported_counter_reaches_minimum");
    expect(d.constraintsApplied).not.toContain(CONSTRAINT.MINIMUM_UNREACHABLE);
  });
});

describe("REGRESSION 5: the equity uplift never contradicts the verdict", () => {
  // No cash gap and no labelled NPV. The uplift used to raise askUnits — putting
  // an equity increase in the ladder — while emitting no request, so the verdict
  // was `accept` next to a ladder that told the user to ask for more units.
  const offer = normalized({
    baseSalary: money(300_000),
    recurringCash: money(354_000),
    equityUnits: 5_000,
  });

  it("says accept with nothing in the ladder to ask for", () => {
    const d = decideStrategy(inputs({ offer }));
    expect(d.verdict).toBe("accept");
    expect(d.componentRequests.some((r) => r.axis === "C_equity")).toBe(false);
    expect(d.askLadder.some((x) => x.label === "Equity units")).toBe(false);
  });

  it("emits both the request and the ladder line once a conversion exists", () => {
    const d = decideStrategy(inputs({ offer, evidence: evidence({ equityNpvPerUnit: money(12) }) }));
    expect(d.componentRequests.some((r) => r.axis === "C_equity")).toBe(true);
    expect(d.askLadder.some((x) => x.label === "Equity units")).toBe(true);
    expect(d.verdict).not.toBe("accept");
  });
});

// ---------------------------------------------------------------------------
// Second review pass. The evidence-supported total was computed correctly but
// only ever recorded a FAILURE — the verdict gate still keyed off the actual
// ask, so a brief could record "no evidence-supported counter reaches your
// minimum" and then hand the user a verdict that says one does.
// ---------------------------------------------------------------------------

describe("REGRESSION 2b: the verdict gate keys off the EVIDENCE-supported counter", () => {
  // Offer $100k, minimum $110k, NO recurring evidence, unrelated one-time
  // evidence, and a target that produces an unbounded $10k A increment
  // ($6,500 gap / lambda 0.65). The actual ask lands exactly on $110k.
  const offer = normalized({
    baseSalary: money(100_000),
    bonusPct: 0,
    attainmentPrior: 0,
    recurringCash: money(100_000),
  });
  const d = decideStrategy(
    inputs({
      offer,
      prefs: prefs({
        riskPosture: "conservative",
        targetRecurring: money(106_500),
        minimumRecurring: money(110_000),
      }),
      evidence: evidence({ baseSalary: null, oneTimeCash: interval(10_000, 20_000, 30_000) }),
    }),
  );

  it("reaches the minimum on the actual ask alone", () => {
    expect(d.openingAnchorRecurring.micros).toBe(money(110_000).micros);
    expect(d.constraintsApplied).toContain(CONSTRAINT.RECURRING_CEILING_ABSENT);
  });

  it("does not let that ask claim R-03's market support", () => {
    expect(d.failures).toContain("no_evidence_supported_counter_reaches_minimum");
    // The old gate used the actual ask, so R-03 asserted an evidence-supported
    // counter in the same decision that recorded the failure above.
    expect(d.verdict).toBe("counter_hard");
    expect(d.verdictRule.id).toBe("R-10");
    expect(d.verdictRule).toEqual(VERDICT_RULES.BELOW_MINIMUM_NO_MARKET_SUPPORT);
  });

  it("still refuses to walk — a reachable floor is a path, just not a backed one", () => {
    expect(d.verdict).not.toBe("walk");
  });
});

describe("REGRESSION 4b: unbounded units cannot carry the verdict either", () => {
  // Offer $100k recurring, minimum $110k with substitution allowed, A ceiling
  // $100k (no headroom), NPV $1,000/unit with NO unit ceiling, and a target that
  // generates ten extra units. Bridged over one year those units are worth
  // exactly the $10k shortfall, so the ACTUAL counter lands on the floor.
  const offer = normalized({
    baseSalary: money(100_000),
    bonusPct: 0,
    attainmentPrior: 0,
    recurringCash: money(100_000),
  });
  const p = prefs({
    targetRecurring: money(105_000),
    minimumRecurring: money(110_000),
    allowSubstitution: true,
    bridgeYears: 1,
  });
  const ev = evidence({
    baseSalary: interval(90_000, 95_000, 100_000),
    equityNpvPerUnit: money(1_000),
  });

  it("names R-10, not R-03, when only unbounded units reach the floor", () => {
    const d = decideStrategy(inputs({ offer, prefs: p, evidence: ev }));
    expect(d.componentRequests.find((r) => r.unit === "equity_units")!.label).toContain("10 units");
    expect(d.constraintsApplied).toContain(CONSTRAINT.EQUITY_CEILING_ABSENT);
    expect(d.failures).toContain("no_evidence_supported_counter_reaches_minimum");
    expect(d.verdict).toBe("counter_hard");
    expect(d.verdictRule.id).toBe("R-10");
  });

  it("earns R-03 back once a unit ceiling bounds those same ten units", () => {
    const d = decideStrategy(
      inputs({ offer, prefs: p, evidence: { ...ev, equityUnitsCeiling: 10 } }),
    );
    expect(d.failures).not.toContain("no_evidence_supported_counter_reaches_minimum");
    expect(d.verdictRule.id).toBe("R-03");
  });
});

describe("REGRESSION 3b: unbounded status is ORed across every axis", () => {
  // Opening improvement $20k: $10k of evidence-bounded A headroom, and the
  // remaining $10k becomes equity through an NPV with no unit ceiling. The A leg
  // being bounded says nothing about the C leg.
  const offer = normalized({
    baseSalary: money(100_000),
    bonusPct: 0,
    attainmentPrior: 0,
    recurringCash: money(100_000),
  });
  const d = decideStrategy(
    inputs({
      offer,
      prefs: prefs({ targetRecurring: money(110_000), bridgeYears: 1 }),
      evidence: evidence({
        baseSalary: interval(100_000, 105_000, 110_000),
        equityNpvPerUnit: money(1_000),
      }),
    }),
  );

  it("splits the ask across a bounded A leg and an unbounded C leg", () => {
    expect(d.openingAnchorRecurring.micros).toBe(money(110_000).micros);
    expect(d.constraintsApplied).toContain(CONSTRAINT.RECURRING_CEILING);
    expect(d.componentRequests.find((r) => r.unit === "equity_units")!.label).toContain("10 units");
    expect(d.constraintsApplied).toContain(CONSTRAINT.EQUITY_CEILING_ABSENT);
  });

  it("refuses to let the bounded A leg vouch for the whole ask", () => {
    expect(d.verdict).toBe("counter");
    expect(d.verdictRule.id).toBe("R-09");
  });

  it("keeps R-04 when every axis carrying a delta really is bounded", () => {
    const bounded = decideStrategy(
      inputs({
        offer,
        prefs: prefs({ targetRecurring: money(110_000), bridgeYears: 1 }),
        evidence: evidence({
          baseSalary: interval(100_000, 105_000, 110_000),
          equityNpvPerUnit: money(1_000),
          equityUnitsCeiling: 25,
        }),
      }),
    );
    expect(bounded.verdictRule.id).toBe("R-04");
  });
});
