import { afterEach, describe, expect, it } from "vitest";
import type { Finding, Passage } from "@/contracts/evidence";
import { encodeDeep } from "@/contracts/wire";
import { validateNumberTrace } from "@/evidence/numberTrace";
import { runStrategistAgent } from "@/agents/strategist";
import {
  clearPolicyEngine,
  MISSING_POLICY_ENGINE_REASON,
  registerPolicyEngine,
} from "@/agents/strategist/policyPort";
import {
  ANCHOR_CALC_ID,
  EVIDENCE_INTERVAL_CALC_ID,
  VERDICT_RULE_CALC_ID,
} from "@/agents/strategist/calculations";
import { encodeStrategistData } from "@/agents/strategist/wire";
import { hasModelKey, narrateWithModel } from "@/agents/strategist/llmNarration";
import {
  SAMPLE_DECISION,
  SAMPLE_EVIDENCE,
  SAMPLE_OFFER,
  SAMPLE_PREFERENCES,
  samplePolicyEngine,
} from "@/agents/strategist/fixtures";

const PASSAGE: Passage = {
  id: "sec-edgar:0000050863:x#0-10",
  sourceKey: "sec-edgar:0000050863:x",
  exactText: "Restructur",
  locator: { charStart: 0, charEnd: 10 },
};

const FINDING: Finding = {
  key: "company:restructuring_charge:acc",
  agentKey: "company",
  kind: "restructuring_charge",
  severity: "medium",
  title: "Restructuring charges disclosed",
  statement: "Restructuring charges were disclosed in the 10-Q filed 2026-07-24 (accession 0000050863-26-000157).",
  confidence: 0.85,
  materiality: "material",
  passageIds: [PASSAGE.id],
  provenance: "public_real",
};

function input() {
  return {
    offer: SAMPLE_OFFER,
    preferences: SAMPLE_PREFERENCES,
    evidence: SAMPLE_EVIDENCE,
    findings: [FINDING],
    passages: [PASSAGE],
  };
}

afterEach(() => clearPolicyEngine());

describe("strategist as reducer", () => {
  it("fails non-permanently when no policy engine is wired, rather than guessing", () => {
    const outcome = runStrategistAgent(input());
    expect(outcome.status).toBe("failed");
    if (outcome.status !== "failed") return;
    expect(outcome.permanent).toBe(false);
    expect(outcome.reason).toBe(MISSING_POLICY_ENGINE_REASON);
  });

  it("accepts a registered engine as well as an injected one", () => {
    registerPolicyEngine(samplePolicyEngine);
    expect(runStrategistAgent(input()).status).toBe("ok");
    clearPolicyEngine();
    expect(runStrategistAgent(input(), { policyEngine: samplePolicyEngine }).status).toBe("ok");
  });

  it("accepts an engine that returns a decision plus its own trace", () => {
    const outcome = runStrategistAgent(input(), {
      policyEngine: () => ({
        decision: SAMPLE_DECISION,
        calculations: [
          {
            id: "calc:base",
            label: "engine base",
            policyVersion: "policy-2026.08.1",
            inputs: {},
            outputs: {
              delta: SAMPLE_DECISION.componentRequests[0].delta,
              absoluteAsk: SAMPLE_DECISION.componentRequests[0].absoluteAsk,
              rationale: SAMPLE_DECISION.componentRequests[0].rationale,
              label: "Base salary",
              unit: "base_salary",
              unitLabel: "base salary",
            },
          },
        ],
      }),
    });
    expect(outcome.status).toBe("ok");
    if (outcome.status !== "ok") return;
    expect(outcome.data.calculations.find((c) => c.id === "calc:base")?.label).toBe("engine base");
  });

  it("does not reimplement the math: every anchor comes from the decision object", () => {
    const outcome = runStrategistAgent(input(), { policyEngine: samplePolicyEngine });
    if (outcome.status !== "ok") throw new Error("expected ok");
    const anchor = outcome.data.calculations.find((c) => c.id === ANCHOR_CALC_ID);
    expect(anchor?.outputs.openingAnchorRecurring).toBe(SAMPLE_DECISION.openingAnchorRecurring);
    expect(anchor?.outputs.requestedBaseSalary).toBe(SAMPLE_DECISION.requestedBaseSalary);
  });

  it("keeps evidence confidence and ask aggressiveness as separate quantities", () => {
    const outcome = runStrategistAgent(input(), { policyEngine: samplePolicyEngine });
    if (outcome.status !== "ok") throw new Error("expected ok");
    const posture = outcome.data.calculations.find((c) => c.id === "strategy:posture");
    expect(posture?.outputs.evidenceConfidence).toBe(0.71);
    expect(posture?.outputs.policyAggressiveness).toBe(0.5);
  });

  it("attaches evidence ids and calculation ids to the decision", () => {
    const outcome = runStrategistAgent(input(), { policyEngine: samplePolicyEngine });
    if (outcome.status !== "ok") throw new Error("expected ok");
    expect(outcome.data.evidenceIds).toContain(PASSAGE.id);
    expect(outcome.data.evidenceIds).toContain("bls-oews:15-1252:41860");
    expect(outcome.data.calculationIds).toContain(ANCHOR_CALC_ID);
    expect(outcome.data.calculationIds).toContain("calc:base");
  });

  it("narrates only numbers the decision object actually contains", () => {
    const outcome = runStrategistAgent(input(), { policyEngine: samplePolicyEngine });
    if (outcome.status !== "ok") throw new Error("expected ok");
    for (const claim of outcome.data.narrative.claims) {
      const trace = validateNumberTrace(claim, outcome.data.calculations, [PASSAGE]);
      expect(trace.failures, `${claim.id}: ${JSON.stringify(trace.failures)}`).toEqual([]);
      expect(trace.untraced, `${claim.id}: ${JSON.stringify(trace.untraced)}`).toEqual([]);
    }
  });

  it("renders the anchor and the requested base in the verdict section", () => {
    const outcome = runStrategistAgent(input(), { policyEngine: samplePolicyEngine });
    if (outcome.status !== "ok") throw new Error("expected ok");
    const verdict = outcome.data.narrative.sections.find((s) => s.id === "verdict");
    expect(verdict?.body).toContain("$216,000");
    expect(verdict?.body).toContain("$196,000");
  });

  it("names the rule that produced the verdict", () => {
    const outcome = runStrategistAgent(input(), { policyEngine: samplePolicyEngine });
    if (outcome.status !== "ok") throw new Error("expected ok");
    const rule = outcome.data.calculations.find((c) => c.id === VERDICT_RULE_CALC_ID);
    expect(rule?.outputs.ruleId).toBe(SAMPLE_DECISION.verdictRule.id);
    const verdict = outcome.data.narrative.sections.find((s) => s.id === "verdict");
    expect(verdict?.body).toContain(SAMPLE_DECISION.verdictRule.name);
    expect(verdict?.body).toContain(SAMPLE_DECISION.verdictRule.explanation);
  });

  it("carries the market band the ask was reasoned against", () => {
    const outcome = runStrategistAgent(input(), { policyEngine: samplePolicyEngine });
    if (outcome.status !== "ok") throw new Error("expected ok");
    const band = outcome.data.calculations.find((c) => c.id === EVIDENCE_INTERVAL_CALC_ID);
    expect(band?.outputs.p50).toBe(SAMPLE_EVIDENCE.p50);
    const section = outcome.data.narrative.sections.find((s) => s.id === "band");
    expect(section?.body).toContain("$201,000");
    expect(section?.body).toContain("46");
  });

  it("states the unit alongside every component figure", () => {
    const outcome = runStrategistAgent(input(), { policyEngine: samplePolicyEngine });
    if (outcome.status !== "ok") throw new Error("expected ok");
    const components = outcome.data.narrative.sections.find((s) => s.id === "components");
    expect(components?.body).toContain("$196,000 of base salary");
    expect(components?.body).toContain("$35,000 of one-time cash");
  });

  it("omits the band section when the engine reasoned without one", () => {
    const outcome = runStrategistAgent(input(), {
      policyEngine: () => ({ ...SAMPLE_DECISION, evidenceInterval: null }),
    });
    if (outcome.status !== "ok") throw new Error("expected ok");
    expect(outcome.data.narrative.sections.find((s) => s.id === "band")).toBeUndefined();
  });

  it("survives an engine that throws, without inventing a decision", () => {
    const outcome = runStrategistAgent(input(), {
      policyEngine: () => {
        throw new Error("infeasible");
      },
    });
    expect(outcome.status).toBe("failed");
    if (outcome.status !== "failed") return;
    expect(outcome.reason).toContain("infeasible");
  });

  it("survives the JSON boundary via MoneyWireV1", () => {
    const outcome = runStrategistAgent(input(), { policyEngine: samplePolicyEngine });
    if (outcome.status !== "ok") throw new Error("expected ok");
    expect(() => JSON.stringify(outcome.data)).toThrow();
    const encoded = encodeStrategistData(outcome.data);
    const json = JSON.stringify(encoded);
    expect(json).toContain('"micros":"196000000000"');
    expect(JSON.stringify(encodeDeep(SAMPLE_DECISION))).toContain('"v":1');
  });
});

describe("optional LLM narration", () => {
  it("is off without a key and returns the deterministic text", async () => {
    const saved = { g: process.env.AI_GATEWAY_API_KEY, a: process.env.ANTHROPIC_API_KEY };
    delete process.env.AI_GATEWAY_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      expect(hasModelKey()).toBe(false);
      const outcome = runStrategistAgent(input(), { policyEngine: samplePolicyEngine });
      if (outcome.status !== "ok") throw new Error("expected ok");
      const r = await narrateWithModel(outcome.data.narrative, outcome.data.calculations);
      expect(r.used).toBe("deterministic");
      expect(r.text).toContain("$196,000");
    } finally {
      if (saved.g) process.env.AI_GATEWAY_API_KEY = saved.g;
      if (saved.a) process.env.ANTHROPIC_API_KEY = saved.a;
    }
  });
});
