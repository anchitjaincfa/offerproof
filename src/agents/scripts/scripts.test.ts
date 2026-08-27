import { describe, expect, it } from "vitest";
import type { Finding, Passage } from "@/contracts/evidence";
import { validateNumberTrace } from "@/evidence/numberTrace";
import { deriveCalculations } from "@/agents/strategist/calculations";
import { SAMPLE_DECISION, SAMPLE_PARSED_OFFER } from "@/agents/strategist/fixtures";
import { runScriptWriter, verifyScriptPack, PROHIBITED_SCRIPT_PHRASES } from "@/agents/scripts";
import { DEFLECTION_KEYS } from "@/agents/scripts/rebuttals";
import type { ScriptInput } from "@/agents/scripts/types";

const PASSAGE: Passage = {
  id: "sec-edgar:0000050863:acc#0-12",
  sourceKey: "sec-edgar:0000050863:acc",
  exactText: "Restructuring",
  locator: { charStart: 0, charEnd: 13 },
};

const FINDING: Finding = {
  key: "company:restructuring_charge:0000050863-26-000157",
  agentKey: "company",
  kind: "restructuring_charge",
  severity: "medium",
  title: "Restructuring charges disclosed",
  statement:
    "Restructuring charges were disclosed in the 10-Q filed 2026-07-24 (accession 0000050863-26-000157).",
  confidence: 0.85,
  materiality: "material",
  passageIds: [PASSAGE.id],
  provenance: "public_real",
};

function input(overrides: Partial<ScriptInput> = {}): ScriptInput {
  return {
    decision: SAMPLE_DECISION,
    calculations: deriveCalculations(SAMPLE_DECISION),
    offer: SAMPLE_PARSED_OFFER,
    findings: [FINDING],
    candidateName: "Alex Rivera",
    recruiterName: "Dana",
    tone: 0.5,
    ...overrides,
  };
}

describe("script writer (no model key required)", () => {
  it("produces an email, a phone script, twelve questions and eight rebuttals", () => {
    const pack = runScriptWriter(input());
    expect(pack.email.body.length).toBeGreaterThan(200);
    expect(pack.phone.sections.length).toBeGreaterThan(3);
    expect(pack.questions).toHaveLength(12);
    expect(pack.rebuttals).toHaveLength(8);
    expect(pack.rebuttals.map((r) => r.key).sort()).toEqual([...DEFLECTION_KEYS].sort());
  });

  it("states the anchor exactly once in the email and once in the phone script", () => {
    const pack = runScriptWriter(input());
    expect(verifyScriptPack(pack, input())).toEqual([]);
    const occurrences = pack.email.body.split(pack.anchorText).length - 1;
    expect(occurrences).toBe(1);
  });

  it("takes the anchor from the policy engine, never from its own arithmetic", () => {
    const pack = runScriptWriter(input());
    expect(pack.anchorText).toBe("$196,000");
    expect(() => runScriptWriter(input({ calculations: [] }))).toThrow(/requestedBaseSalary/);
  });

  it("acknowledges the offer deadline", () => {
    const pack = runScriptWriter(input());
    expect(pack.email.body).toContain("2026-09-04");
    const noDeadline = input({ offer: { ...SAMPLE_PARSED_OFFER, deadlineAt: null } });
    expect(verifyScriptPack(runScriptWriter(noDeadline), noDeadline)).toEqual([]);
  });

  it("quotes employer facts verbatim from findings and never paraphrases", () => {
    const pack = runScriptWriter(input());
    for (const claim of pack.employerClaims) {
      const finding = [FINDING].find((f) => f.key === claim.findingKey);
      expect(claim.text).toBe(finding?.statement);
      expect(pack.email.body).toContain(claim.text);
    }
  });

  it("makes no employer claim at all when there are no findings", () => {
    const pack = runScriptWriter(input({ findings: [] }));
    expect(pack.employerClaims).toEqual([]);
    expect(pack.email.body).not.toContain("public filings");
  });

  it("never threatens, never invents a competing offer, never asserts law", () => {
    for (const tone of [0, 0.5, 1]) {
      const i = input({ tone });
      const pack = runScriptWriter(i);
      expect(verifyScriptPack(pack, i)).toEqual([]);
      const all = [
        pack.email.body,
        ...pack.phone.sections.flatMap((s) => s.lines),
        ...pack.rebuttals.map((r) => r.response),
      ]
        .join(" ")
        .toLowerCase();
      for (const phrase of PROHIBITED_SCRIPT_PHRASES) expect(all).not.toContain(phrase);
    }
  });

  it("moves tone across the dial without changing the anchor", () => {
    const warm = runScriptWriter(input({ tone: 0 }));
    const firm = runScriptWriter(input({ tone: 1 }));
    expect(warm.email.band).toBe("warm");
    expect(firm.email.band).toBe("firm");
    expect(warm.email.body).not.toBe(firm.email.body);
    expect(warm.anchorText).toBe(firm.anchorText);
  });

  it("tunes the question set to the offer and the findings", () => {
    const withEquity = runScriptWriter(input()).questions.map((q) => q.id);
    expect(withEquity).toContain("equity_basis");
    expect(withEquity).toContain("stability_hiring");
    const noEquity = runScriptWriter(
      input({ offer: { ...SAMPLE_PARSED_OFFER, equity: null, deadlineAt: null }, findings: [] }),
    ).questions.map((q) => q.id);
    expect(noEquity).not.toContain("equity_basis");
    expect(noEquity).toHaveLength(12);
  });

  it("is deterministic: same input, same pack", () => {
    expect(JSON.stringify(runScriptWriter(input()).questions)).toBe(
      JSON.stringify(runScriptWriter(input()).questions),
    );
  });

  it("keeps every number in the scripts traceable", () => {
    const pack = runScriptWriter(input());
    for (const claim of pack.claims) {
      const trace = validateNumberTrace(claim, pack.calculations, [PASSAGE]);
      expect(trace.failures, `${claim.id}: ${JSON.stringify(trace.failures)}`).toEqual([]);
      expect(trace.untraced, `${claim.id}: ${JSON.stringify(trace.untraced)}`).toEqual([]);
    }
  });

  it("flags a tampered pack rather than quietly shipping it", () => {
    const i = input();
    const pack = runScriptWriter(i);
    const doubled = { ...pack, email: { ...pack.email, body: `${pack.email.body}\n${pack.anchorText}` } };
    expect(verifyScriptPack(doubled, i).some((v) => v.kind === "anchor_not_stated_once")).toBe(true);

    const forged = {
      ...pack,
      employerClaims: [{ findingKey: FINDING.key, text: "Intel is winding down this division." }],
    };
    expect(verifyScriptPack(forged, i).some((v) => v.kind === "unbacked_employer_claim")).toBe(true);
  });
});
