import { describe, expect, it } from "vitest";
import { encodeDeep } from "@/contracts/wire";
import type { Money } from "@/contracts/money";
import type { PolicyName, RequestUnit, StrategyDecision } from "@/contracts/policy";
import { money } from "@/domain/money/money";
import { timesCount } from "@/domain/quantity/count";
import { allocate, allocatedRecurringTotal } from "./allocation";
import { CONSTRAINT } from "./constraints";
import { evidence, inputs, interval, normalized, prefs } from "./fixtures";
import type { PolicyInputs } from "./inputs";
import { decideStrategy } from "./strategy";

const POSTURES: readonly PolicyName[] = ["conservative", "balanced", "assertive"];
const TARGETS = [200_000, 236_000, 250_000, 300_000, 380_000, 500_000];
const BRIDGE_YEARS = [1, 2, 3];

/** A deterministic grid. No randomness, so a failure is always reproducible. */
function grid(): PolicyInputs[] {
  const out: PolicyInputs[] = [];
  for (const target of TARGETS)
    for (const riskPosture of POSTURES)
      for (const bridgeYears of BRIDGE_YEARS)
        for (const authorizeStretch of [false, true])
          for (const oneTime of [null, interval(20_000, 60_000, 120_000)])
            for (const npv of [null, money(12)])
              out.push(
                inputs({
                  offer: normalized({ oneTimeCash: money(20_000), equityUnits: 5_000 }),
                  prefs: prefs({ targetRecurring: money(target), riskPosture, bridgeYears, authorizeStretch }),
                  evidence: evidence({ oneTimeCash: oneTime, equityNpvPerUnit: npv, equityUnitsCeiling: null }),
                }),
              );
  return out;
}

const GRID = grid();

function askByUnit(d: StrategyDecision, unit: RequestUnit): Money | null {
  const r = d.componentRequests.find((x) => x.unit === unit);
  return r ? r.absoluteAsk : null;
}

describe(`metamorphic invariants over ${GRID.length} deterministic scenarios`, () => {
  it("allocations sum to the OPENING IMPROVEMENT, not to the target gap", () => {
    for (const s of GRID) {
      const a = allocate(s);
      // delta_A + delta_B/bridge + delta_C/bridge + unallocated == gap / lambda, exactly.
      expect(allocatedRecurringTotal(a).micros).toBe(a.openingImprovement.micros);
      if (a.targetGap.micros > 0n) {
        // And the improvement is strictly larger than the gap, because lambda < 1.
        expect(a.openingImprovement.micros).toBeGreaterThan(a.targetGap.micros);
      }
    }
  });

  it("never proposes a negative movement on any axis", () => {
    for (const s of GRID) {
      const a = allocate(s);
      expect(a.targetGap.micros >= 0n).toBe(true);
      expect(a.deltaA.micros >= 0n).toBe(true);
      expect(a.deltaB.micros >= 0n).toBe(true);
      expect(a.deltaCUnits >= 0).toBe(true);
      expect(a.unallocatedResidual.micros >= 0n).toBe(true);
    }
  });

  it("tags every request with the unit it is denominated in", () => {
    for (const s of GRID) {
      const d = decideStrategy(s);
      for (const r of d.componentRequests) {
        if (r.unit === "base_salary" || r.unit === "recurring_cash") expect(r.axis).toBe("A_recurring_cash");
        if (r.unit === "one_time_cash") expect(r.axis).toBe("B_one_time_cash");
        if (r.unit === "equity_units") expect(r.axis).toBe("C_equity");
      }
      // A recurring ask always ships both units, because they are different numbers.
      const units = d.componentRequests.filter((r) => r.axis === "A_recurring_cash").map((r) => r.unit);
      expect(units.length === 0 || units.length === 2).toBe(true);
    }
  });

  it("always names the rule that produced the verdict", () => {
    const seen = new Set<string>();
    for (const s of GRID) {
      const d = decideStrategy(s);
      expect(d.verdictRule.id).toMatch(/^R-\d\d$/);
      expect(d.verdictRule.name.length).toBeGreaterThan(0);
      expect(d.verdictRule.explanation.length).toBeGreaterThan(20);
      if (d.verdict === "walk") {
        expect(d.constraintsApplied.some((c) => c.startsWith("walk_rule:"))).toBe(true);
      }
      seen.add(d.verdictRule.id);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it("every monetary ask is at least the corresponding offered component", () => {
    for (const s of GRID) {
      const d = decideStrategy(s);
      expect(d.openingAnchorRecurring.micros).toBeGreaterThanOrEqual(s.offer.recurringCash.micros);
      expect(d.requestedBaseSalary.micros).toBeGreaterThanOrEqual(s.offer.baseSalary.micros);

      const askA = askByUnit(d, "recurring_cash");
      if (askA) expect(askA.micros).toBeGreaterThanOrEqual(s.offer.recurringCash.micros);

      // The base-salary request is a DIFFERENT number in a different unit, and is
      // checked against the offered base rather than against recurring cash.
      const askBase = askByUnit(d, "base_salary");
      if (askBase) expect(askBase.micros).toBeGreaterThanOrEqual(s.offer.baseSalary.micros);

      const askB = askByUnit(d, "one_time_cash");
      if (askB) expect(askB.micros).toBeGreaterThanOrEqual(s.offer.oneTimeCash.micros);

      const askC = askByUnit(d, "equity_units");
      if (askC && s.evidence.equityNpvPerUnit) {
        expect(askC.micros).toBeGreaterThanOrEqual(
          timesCount(s.evidence.equityNpvPerUnit, s.offer.equityUnits ?? 0).micros,
        );
      }
      for (const r of d.componentRequests) expect(r.delta.micros >= 0n).toBe(true);
    }
  });

  it("a capped base routes the residual onward — value never evaporates", () => {
    let sawCappedWithHeadroom = 0;
    for (const s of GRID) {
      const a = allocate(s);
      if (!a.constraints.includes(CONSTRAINT.RECURRING_CEILING)) continue;
      if (a.supportedOneTime === null) continue;
      const headroomB = a.supportedOneTime.micros - s.offer.oneTimeCash.micros;
      if (headroomB <= 0n) continue;
      sawCappedWithHeadroom++;
      // The capped recurring amount reappears on B (or, failing that, on C or in
      // the reported residual). It is never dropped.
      expect(a.deltaB.micros > 0n).toBe(true);
      expect(allocatedRecurringTotal(a).micros).toBe(a.openingImprovement.micros);
    }
    expect(sawCappedWithHeadroom).toBeGreaterThan(0);
  });

  it("puts an equity line in the ladder if and only if it emits an equity request", () => {
    // A brief that says "accept" while listing something to ask for is incoherent.
    // The ladder line and the ComponentRequest stand or fall together.
    let sawBoth = 0;
    for (const s of GRID) {
      const d = decideStrategy(s);
      const hasRequest = d.componentRequests.some((r) => r.axis === "C_equity");
      const hasLadderLine = d.askLadder.some((x) => x.label === "Equity units");
      expect(hasLadderLine).toBe(hasRequest);
      if (hasRequest) sawBoth++;
      if (d.verdict === "accept") expect(hasLadderLine).toBe(false);
    }
    expect(sawBoth).toBeGreaterThan(0);
  });

  it("raising the target never lowers any ask", () => {
    for (const riskPosture of POSTURES)
      for (const bridgeYears of BRIDGE_YEARS)
        for (const authorizeStretch of [false, true]) {
          let prevA = -1n;
          let prevB = -1n;
          let prevBase = -1n;
          for (const target of [...TARGETS].sort((x, y) => x - y)) {
            const d = decideStrategy(
              inputs({
                offer: normalized({ oneTimeCash: money(20_000) }),
                prefs: prefs({ targetRecurring: money(target), riskPosture, bridgeYears, authorizeStretch }),
                evidence: evidence({ oneTimeCash: interval(20_000, 60_000, 120_000) }),
              }),
            );
            expect(d.openingAnchorRecurring.micros).toBeGreaterThanOrEqual(prevA);
            expect(d.requestedBaseSalary.micros).toBeGreaterThanOrEqual(prevBase);
            const askB = askByUnit(d, "one_time_cash");
            const bMicros = askB ? askB.micros : 0n;
            if (prevB > 0n) expect(bMicros).toBeGreaterThanOrEqual(prevB);
            prevA = d.openingAnchorRecurring.micros;
            prevBase = d.requestedBaseSalary.micros;
            prevB = bMicros;
          }
        }
  });

  it("moving from conservative to assertive never lowers the recurring ask", () => {
    for (const target of TARGETS)
      for (const bridgeYears of BRIDGE_YEARS)
        for (const authorizeStretch of [false, true]) {
          const asks = POSTURES.map((riskPosture) =>
            decideStrategy(
              inputs({
                offer: normalized({ oneTimeCash: money(20_000) }),
                prefs: prefs({ targetRecurring: money(target), riskPosture, bridgeYears, authorizeStretch }),
                evidence: evidence({ oneTimeCash: interval(20_000, 60_000, 120_000) }),
              }),
            ).openingAnchorRecurring.micros,
          );
          // conservative (lambda 0.65) <= balanced (0.5) <= assertive (0.35)
          expect(asks[1]).toBeGreaterThanOrEqual(asks[0]);
          expect(asks[2]).toBeGreaterThanOrEqual(asks[1]);
        }
  });
});

/** Money holds a bigint, and JSON.stringify throws on those. encodeDeep is the contract. */
function serialize(value: unknown): string {
  return JSON.stringify(encodeDeep(value));
}

function monetaryShape(d: StrategyDecision) {
  return {
    verdict: d.verdict,
    lambda: d.lambda,
    openingAnchorRecurring: d.openingAnchorRecurring,
    requestedBaseSalary: d.requestedBaseSalary,
    componentRequests: [...d.componentRequests].sort((a, b) => a.axis.localeCompare(b.axis)),
    constraintsApplied: d.constraintsApplied,
    failures: d.failures,
    stretchAnchor: d.stretchAnchor,
    evidenceConfidence: d.evidenceConfidence,
    policyAggressiveness: d.policyAggressiveness,
    evidenceIds: d.evidenceIds,
    calculationIds: d.calculationIds,
  };
}

describe("input ordering is never load-bearing", () => {
  it("reordering evidence source keys changes nothing", () => {
    const keys = ["bls_oews:15-1252", "dol:h1b-2026", "careeronestop:wa"];
    const forward = decideStrategy({
      ...inputs(),
      evidence: evidence({ baseSalary: interval(210_000, 232_000, 250_000, { sourceKeys: keys }) }),
    });
    const reversed = decideStrategy({
      ...inputs(),
      evidence: evidence({ baseSalary: interval(210_000, 232_000, 250_000, { sourceKeys: [...keys].reverse() }) }),
    });
    expect(serialize(reversed)).toBe(serialize(forward));
  });

  it("reordering hard disqualifiers changes nothing", () => {
    const dqs = [
      { key: "non_compete_global", detail: "worldwide, 24 months" },
      { key: "arbitration_class_waiver", detail: "mandatory" },
      { key: "clawback_unbounded", detail: "no time limit" },
    ];
    const forward = decideStrategy(inputs({ hardDisqualifiers: dqs }));
    const reversed = decideStrategy(inputs({ hardDisqualifiers: [...dqs].reverse() }));
    expect(serialize(reversed)).toBe(serialize(forward));
  });

  it("reordering component priority moves the ladder but never a number", () => {
    const forward = decideStrategy({
      ...inputs(),
      offer: normalized({ oneTimeCash: money(20_000) }),
      evidence: evidence({ oneTimeCash: interval(20_000, 60_000, 120_000) }),
    });
    const reordered = decideStrategy({
      ...inputs(),
      offer: normalized({ oneTimeCash: money(20_000) }),
      evidence: evidence({ oneTimeCash: interval(20_000, 60_000, 120_000) }),
      prefs: prefs({ componentPriority: ["C_equity", "B_one_time_cash", "A_recurring_cash"] }),
    });
    expect(serialize(monetaryShape(reordered))).toBe(serialize(monetaryShape(forward)));
    expect(reordered.askLadder.length).toBe(forward.askLadder.length);
  });
});
