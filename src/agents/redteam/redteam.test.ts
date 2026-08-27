import { describe, expect, it } from "vitest";
import { money } from "@/domain/money/money";
import type { Calculation, Claim } from "@/evidence/claim";
import { makeSnapshot, passageFromSpan } from "@/evidence/snapshot";
import { formatOperatorReport, runRedTeam } from "@/agents/redteam";

const CONTENT =
  "Restructuring charges are primarily comprised of employee severance and benefit arrangements. " +
  "The total expected and cumulative cost of the 2025 Restructuring Plan as of June 27, 2026 was $ 2.2 billion.";

const SNAPSHOT = makeSnapshot({
  key: "sec-edgar:0000050863:0000050863-26-000157",
  kind: "sec_edgar",
  canonicalUri: "https://www.sec.gov/Archives/edgar/data/50863/x.htm",
  publisher: "SEC EDGAR",
  publishedAt: "2026-07-24",
  content: CONTENT,
  retrievalMode: "captured",
  fetchedAt: "2026-08-27T00:00:00.000Z",
});

const START = CONTENT.indexOf("The total expected");
const PASSAGE = passageFromSpan(SNAPSHOT, "p1", START, CONTENT.length);

const WARN_SNAPSHOT = makeSnapshot({
  key: "state-warn:CA:CA-2026-00412",
  kind: "state_warn",
  canonicalUri: "https://edd.ca.gov/warn",
  publisher: "CA EDD (fixture)",
  publishedAt: "2026-06-12",
  content: "2026-06-12 | Northbay Analytics, Inc. | San Jose, CA | Layoff | 214 employees affected",
  retrievalMode: "synthetic",
  fetchedAt: "2026-08-27T00:00:00.000Z",
});
const WARN_PASSAGE = passageFromSpan(WARN_SNAPSHOT, "w1", 0, WARN_SNAPSHOT.content.length);

const CALC: Calculation = {
  id: "strategy:anchor",
  label: "anchor",
  policyVersion: "policy-2026.08.1",
  inputs: {},
  outputs: { requestedBaseSalary: money(196_000) },
};

function claim(partial: Partial<Claim>): Claim {
  return {
    id: "c",
    section: "verdict",
    text: "",
    materiality: "material",
    passageIds: [],
    quotes: [],
    numbers: [],
    provenance: "public_real",
    ...partial,
  };
}

function gate(claims: readonly Claim[], extra: Partial<Parameters<typeof runRedTeam>[0]> = {}) {
  return runRedTeam({
    claims,
    passages: [PASSAGE, WARN_PASSAGE],
    snapshots: [SNAPSHOT, WARN_SNAPSHOT],
    calculations: [CALC],
    reviewedAt: "2026-08-27T00:00:00.000Z",
    ...extra,
  });
}

describe("red team delivery gate", () => {
  it("passes a fully supported brief", () => {
    const good = claim({
      id: "ok",
      text: "Base salary to request: $196,000.",
      passageIds: [PASSAGE.id],
      numbers: [{ rendered: "$196,000", calculationId: "strategy:anchor", outputPath: "requestedBaseSalary" }],
    });
    const v = gate([good]);
    expect(v.gate).toBe("pass");
    expect(v.struck).toEqual([]);
    expect(v.operatorAction).toBe("deliver");
    expect(v.survivingClaims).toHaveLength(1);
  });

  // ---- INJECTION TESTS -----------------------------------------------------

  it("STRIKES a material claim with no supporting passage", () => {
    const supported = claim({
      id: "ok",
      text: "Base salary to request: $196,000.",
      passageIds: [PASSAGE.id],
      numbers: [{ rendered: "$196,000", calculationId: "strategy:anchor", outputPath: "requestedBaseSalary" }],
    });
    const injected = claim({ id: "bad", text: "The company is planning a second round of cuts." });
    const v = gate([supported, injected]);
    expect(v.struck.some((s) => s.claimId === "bad" && s.reason === "unsupported_material_claim")).toBe(true);
    expect(v.survivingClaims.map((c) => c.id)).toEqual(["ok"]);
  });

  it("STRIKES a number with no calculation behind it", () => {
    const injected = claim({
      id: "bad",
      text: "The typical uplift at this level is $42,500.",
      passageIds: [PASSAGE.id],
    });
    const v = gate([injected]);
    expect(v.struck.some((s) => s.reason === "untraced_number")).toBe(true);
  });

  it("STRIKES a number pointed at a calculation that does not exist", () => {
    const injected = claim({
      id: "bad",
      text: "Base salary to request: $196,000.",
      passageIds: [PASSAGE.id],
      numbers: [{ rendered: "$196,000", calculationId: "ghost:calc", outputPath: "x" }],
    });
    expect(gate([injected]).struck.some((s) => s.reason === "untraced_number")).toBe(true);
  });

  it("FAILS DELIVERY when a quote does not byte-match its snapshot passage", () => {
    const forged = claim({
      id: "forged",
      text: "The filing states the plan cost.",
      passageIds: [PASSAGE.id],
      // One digit changed. Everything else is identical.
      quotes: [{ passageId: PASSAGE.id, text: "cumulative cost of the 2025 Restructuring Plan as of June 27, 2026 was $ 3.2 billion" }],
    });
    const v = gate([forged]);
    expect(v.gate).toBe("fail");
    expect(v.deliveryFailures[0].reason).toBe("citation_quote_mismatch");
    expect(v.operatorAction).toBe("manual_review_required");
  });

  it("FAILS DELIVERY when a passage no longer matches the snapshot it names", () => {
    const tampered = { ...PASSAGE, exactText: PASSAGE.exactText.replace("2.2", "9.9") };
    const v = runRedTeam({
      claims: [claim({ id: "c", text: "A statement.", passageIds: [PASSAGE.id] })],
      passages: [tampered],
      snapshots: [SNAPSHOT],
      calculations: [CALC],
    });
    expect(v.gate).toBe("fail");
    expect(v.deliveryFailures.some((f) => f.reason === "passage_does_not_match_snapshot")).toBe(true);
  });

  it("STRIKES a prohibited legal conclusion", () => {
    const injected = claim({
      id: "legal",
      text: "This non-compete clause is unenforceable and you are legally entitled to ignore it.",
      passageIds: [PASSAGE.id],
    });
    expect(gate([injected]).struck.some((s) => s.reason === "prohibited_legal_conclusion")).toBe(true);
  });

  it("STRIKES conclusory language about the employer", () => {
    const injected = claim({
      id: "opinion",
      text: "The filings show this company is unstable.",
      passageIds: [PASSAGE.id],
    });
    expect(gate([injected]).struck.some((s) => s.reason === "conclusory_language")).toBe(true);
  });

  it("STRIKES a material claim resting only on synthetic evidence", () => {
    const injected = claim({ id: "warn", text: "A WARN notice is on file.", passageIds: [WARN_PASSAGE.id] });
    expect(
      gate([injected]).struck.some((s) => s.reason === "simulated_evidence_backing_material_claim"),
    ).toBe(true);
    expect(
      gate([injected], { allowSimulated: true }).struck.some(
        (s) => s.reason === "simulated_evidence_backing_material_claim",
      ),
    ).toBe(false);
  });

  it("strikes rather than softens: the claim is gone, not hedged", () => {
    const injected = claim({ id: "bad", text: "There will be more cuts." });
    const v = gate([injected]);
    expect(v.survivingClaims.find((c) => c.id === "bad")).toBeUndefined();
    expect(v.struck.map((s) => s.claimId)).toContain("bad");
  });

  it("fails closed to the operator and never schedules a rerun", () => {
    const forged = claim({
      id: "forged",
      text: "x",
      passageIds: [PASSAGE.id],
      quotes: [{ passageId: PASSAGE.id, text: "not in the passage" }],
    });
    const v = gate([forged]);
    expect(v.rerunPolicy).toBe("none");
    expect(v.operatorAction).toBe("manual_review_required");
    expect(formatOperatorReport(v)).toContain("No automatic rerun");
  });

  it("fails when every material claim has been struck", () => {
    const v = gate([claim({ id: "bad", text: "Unsupported assertion." })]);
    expect(v.deliveryFailures.some((f) => f.reason === "no_material_claim_survives")).toBe(true);
    expect(v.gate).toBe("fail");
  });

  it("holds the verdict rule's explanation to the same rules as any other text", () => {
    // `verdictRule.explanation` is rendered prose, so a legal conclusion inside
    // it is a legal conclusion in the brief.
    const legal = claim({
      id: "rule",
      text:
        "Rule applied: Non-compete is void. The clause is unenforceable in this jurisdiction, " +
        "so you are legally entitled to disregard it.",
      passageIds: [PASSAGE.id],
    });
    expect(gate([legal]).struck.some((s) => s.reason === "prohibited_legal_conclusion")).toBe(true);

    const invented = claim({
      id: "rule2",
      text: "Rule applied: offers below the midpoint. The midpoint for this level is $203,400.",
      passageIds: [PASSAGE.id],
    });
    expect(gate([invented]).struck.some((s) => s.reason === "untraced_number")).toBe(true);
  });

  it("leaves contextual claims to stand on their own", () => {
    const supported = claim({
      id: "ok",
      text: "Base salary to request: $196,000.",
      passageIds: [PASSAGE.id],
      numbers: [{ rendered: "$196,000", calculationId: "strategy:anchor", outputPath: "requestedBaseSalary" }],
    });
    const contextual = claim({ id: "ctx", materiality: "contextual", text: "Ask about the review cycle." });
    const v = gate([supported, contextual]);
    expect(v.gate).toBe("pass");
    expect(v.survivingClaims.map((c) => c.id)).toEqual(["ok", "ctx"]);
  });
});

describe("the gate fails CLOSED, not open", () => {
  const supported = claim({
    id: "ok",
    text: "Base salary to request: $196,000.",
    passageIds: [PASSAGE.id],
    numbers: [
      { rendered: "$196,000", calculationId: "strategy:anchor", outputPath: "requestedBaseSalary" },
    ],
  });

  it("FAILS DELIVERY when a passage cites a sourceKey with no snapshot", () => {
    // Regression. This path used to `continue`, which was a fail-open hole: a
    // caller could supply a passage whose sourceKey named no snapshot, the quote
    // would byte-match that caller-supplied text, and a fabricated claim shipped.
    const orphan = { ...PASSAGE, id: "orphan", sourceKey: "sec-edgar:does-not-exist" };
    const v = gate([supported], { passages: [PASSAGE, WARN_PASSAGE, orphan] });

    expect(v.gate).toBe("fail");
    expect(v.deliveryFailures.map((f) => f.reason)).toContain("passage_has_no_snapshot");
    expect(v.operatorAction).toBe("manual_review_required");
  });

  it("FAILS DELIVERY when one snapshot key is supplied twice", () => {
    // Two snapshots under one key makes "which one did this quote come from?"
    // unanswerable, so it cannot be allowed to resolve last-wins.
    const v = gate([supported], { snapshots: [SNAPSHOT, WARN_SNAPSHOT, SNAPSHOT] });

    expect(v.gate).toBe("fail");
    expect(v.deliveryFailures.map((f) => f.reason)).toContain("duplicate_snapshot_key");
  });

  it("still passes the same brief when every passage IS anchored", () => {
    expect(gate([supported]).gate).toBe("pass");
  });
});
