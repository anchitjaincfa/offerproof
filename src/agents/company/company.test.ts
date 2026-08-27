import { describe, expect, it } from "vitest";
import type { Finding } from "@/contracts/evidence";
import { EdgarClient } from "@/research/edgar/client";
import { createWarnRegistry } from "@/research/warn";
import { unresolvedEmployer } from "@/research/edgar/entity";
import { verifyPassageAgainstSnapshot } from "@/evidence/snapshot";
import {
  assertFindingsAreFactual,
  ConclusoryFindingError,
  runCompanyHealthAgent,
} from "@/agents/company";
import { CONCLUSORY_TERMS, findConclusoryLanguage } from "@/agents/company/language";
import { DETECTORS } from "@/agents/company/detectors";

async function run(name: string, opts: { warn?: boolean } = {}) {
  const edgar = new EdgarClient({ mode: "fixture" });
  const employer = await edgar.resolveEmployer(name);
  return runCompanyHealthAgent(
    {
      employer,
      warnAdapters: opts.warn ? createWarnRegistry({ mode: "fixture" }) : undefined,
    },
    { edgar },
  );
}

describe("company health agent (no model key required)", () => {
  it("detects an Item 5.02 departure in a real 8-K", async () => {
    const result = await run("Intel Corporation");
    expect(result.outcome.status).toBe("ok");
    if (result.outcome.status !== "ok") return;
    const kinds = result.outcome.findings.map((f) => f.kind);
    expect(kinds).toContain("leadership_change");
  });

  it("detects restructuring and impairment charges in a real 10-Q", async () => {
    const result = await run("Intel Corporation");
    if (result.outcome.status !== "ok") throw new Error("expected findings");
    const ids = result.outcome.findings.map((f) => f.key);
    expect(ids.some((k) => k.includes("restructuring_charge"))).toBe(true);
  });

  it("detects going-concern language in a real 10-K", async () => {
    const result = await run("CareView Communications Inc");
    if (result.outcome.status !== "ok") throw new Error("expected findings");
    const gc = result.outcome.findings.find((f) => f.kind === "going_concern");
    expect(gc).toBeDefined();
    expect(gc?.severity).toBe("critical");
  });

  it("detects a workforce reduction in a real Item 2.05 8-K", async () => {
    const result = await run("Coursera, Inc.");
    if (result.outcome.status !== "ok") throw new Error("expected findings");
    expect(result.outcome.findings.some((f) => f.kind === "layoff_event")).toBe(true);
  });

  it("gives every finding at least one passage that byte-matches its snapshot", async () => {
    const result = await run("Intel Corporation");
    if (result.outcome.status !== "ok") throw new Error("expected findings");
    const passageById = new Map(result.passages.map((p) => [p.id, p]));
    const snapshotByKey = new Map(result.snapshots.map((s) => [s.key, s]));
    for (const finding of result.outcome.findings) {
      expect(finding.passageIds.length).toBeGreaterThan(0);
      for (const id of finding.passageIds) {
        const p = passageById.get(id);
        expect(p).toBeDefined();
        if (!p) continue;
        const snap = snapshotByKey.get(p.sourceKey);
        expect(snap).toBeDefined();
        if (snap) expect(verifyPassageAgainstSnapshot(p, snap)).toBe(true);
      }
    }
  });

  it("returns no_data with an honest reason for a private company", async () => {
    const result = await run("Northbay Analytics");
    expect(result.outcome.status).toBe("no_data");
    if (result.outcome.status !== "no_data") return;
    expect(result.outcome.reason).toContain("Private companies have no EDGAR presence");
  });

  it("treats an unresolved employer as terminal, not as a failure", async () => {
    const edgar = new EdgarClient({ mode: "fixture" });
    const result = await runCompanyHealthAgent({ employer: unresolvedEmployer("Some LLC") }, { edgar });
    expect(result.outcome.status).toBe("no_data");
  });

  it("surfaces WARN notices as simulated-provenance findings", async () => {
    const edgar = new EdgarClient({ mode: "fixture" });
    const employer = await edgar.resolveEmployer("Coursera, Inc.");
    const result = await runCompanyHealthAgent(
      { employer, warnAdapters: createWarnRegistry({ mode: "fixture" }) },
      { edgar },
    );
    if (result.outcome.status !== "ok") throw new Error("expected findings");
    const warnFindings = result.outcome.findings.filter((f) => f.kind === "warn_filing");
    for (const f of warnFindings) expect(f.provenance).toBe("simulated");
  });
});

describe("findings state facts, never conclusions", () => {
  it("never emits conclusory language for any employer in the fixture set", async () => {
    for (const name of ["Intel Corporation", "Coursera, Inc.", "CareView Communications Inc"]) {
      const result = await run(name, { warn: true });
      if (result.outcome.status !== "ok") continue;
      for (const f of result.outcome.findings) {
        const violations = findConclusoryLanguage(`${f.title} ${f.statement}`);
        expect(violations, `${name} / ${f.key}: ${JSON.stringify(violations)}`).toEqual([]);
      }
    }
  });

  it("keeps every detector template free of conclusory language", () => {
    for (const d of DETECTORS) {
      expect(findConclusoryLanguage(`${d.title} ${d.statementTemplate}`)).toEqual([]);
    }
  });

  it("throws if a finding ever asserts a conclusion", () => {
    const bad: Finding = {
      key: "x",
      agentKey: "company",
      kind: "restructuring_charge",
      severity: "high",
      title: "Restructuring",
      statement: "The filings show this company is unstable and you should avoid the offer.",
      confidence: 0.9,
      materiality: "material",
      passageIds: ["p1"],
      provenance: "public_real",
    };
    expect(() => assertFindingsAreFactual([bad])).toThrow(ConclusoryFindingError);
  });

  it("throws if a finding has no supporting passage", () => {
    const bad: Finding = {
      key: "x",
      agentKey: "company",
      kind: "restructuring_charge",
      severity: "high",
      title: "Restructuring charges disclosed",
      statement: "Restructuring charges were disclosed in the 10-Q filed 2026-07-24.",
      confidence: 0.9,
      materiality: "material",
      passageIds: [],
      provenance: "public_real",
    };
    expect(() => assertFindingsAreFactual([bad])).toThrow();
  });

  it("keeps the banned-term list non-empty and lowercase", () => {
    expect(CONCLUSORY_TERMS.length).toBeGreaterThan(10);
    for (const t of CONCLUSORY_TERMS) expect(t).toBe(t.toLowerCase());
  });
});
