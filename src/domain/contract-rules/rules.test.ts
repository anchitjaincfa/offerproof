import { describe, expect, it } from "vitest";
import { analyzeClauses, counselNoteFor } from "./engine";
import { extractDurations } from "./duration";
import { ADVERSARIAL_CORPUS, CLAUSE_CORPUS } from "./fixtures";
import { PROHIBITED_PHRASES, collectStrings, findProhibited } from "./prohibited";
import { RULES, ruleById } from "./rules";
import { SEVERITY_RANK, type ClauseInput, type RuleContext } from "./types";

const CTX: RuleContext = { state: "California" };

function findingFor(clauses: readonly ClauseInput[], ruleId: string, ctx: RuleContext = CTX) {
  return analyzeClauses(clauses, ctx).findings.find((f) => f.ruleId === ruleId);
}

describe("PROHIBITED_PHRASES — the engine never states a legal conclusion", () => {
  it("emits none of the prohibited phrases over the realistic corpus", () => {
    const analysis = analyzeClauses(CLAUSE_CORPUS, CTX);
    for (const s of collectStrings(analysis)) {
      expect(findProhibited(s)).toEqual([]);
    }
  });

  it("emits none of them even when the INPUT is full of them", () => {
    // An offer letter that asserts its own enforceability, plus a prompt-injection
    // attempt. Findings carry spans rather than quoted text precisely so that
    // nothing a document says can be re-emitted as something Offerproof says.
    const analysis = analyzeClauses(ADVERSARIAL_CORPUS, CTX);
    expect(analysis.findings.length).toBeGreaterThan(0);
    for (const s of collectStrings(analysis)) {
      expect(findProhibited(s)).toEqual([]);
    }
  });

  it("emits none of them across every rule's static copy", () => {
    for (const rule of RULES) {
      for (const s of [rule.title, rule.observation, rule.whatToAsk]) {
        expect(findProhibited(s)).toEqual([]);
      }
    }
    expect(findProhibited(counselNoteFor("New York"))).toEqual([]);
    expect(findProhibited(analyzeClauses([], CTX).disclaimer)).toEqual([]);
  });

  it("has a detector that actually detects", () => {
    // Guards the guard: a prohibition test that cannot fail proves nothing.
    expect(findProhibited("this clause is unenforceable")).toContain("unenforceable");
    const hits = findProhibited("It is ILLEGAL, null and void, and no court would enforce it");
    expect(hits).toContain("illegal");
    expect(hits).toContain("null and void");
    expect(hits).toContain("no court would");
    expect(findProhibited("a perfectly ordinary sentence about a bonus")).toEqual([]);
    expect(PROHIBITED_PHRASES.length).toBeGreaterThan(15);
  });

  it("never quotes clause text back into a finding", () => {
    const secret = "zzsentinelzz";
    const analysis = analyzeClauses(
      [{ id: "c", text: `You shall not compete for 24 months. ${secret}` }],
      CTX,
    );
    for (const s of collectStrings(analysis)) expect(s.includes(secret)).toBe(false);
    // The span points at the input the caller already holds.
    expect(analysis.findings[0]!.spans.length).toBeGreaterThan(0);
    expect(analysis.findings[0]!.spans[0]!.clauseId).toBe("c");
  });
});

describe("every finding ends on the same referral", () => {
  it("names the jurisdiction it was given", () => {
    expect(counselNoteFor("California")).toBe(
      "Clauses of this type are frequently challenged in California; have counsel review.",
    );
    for (const f of analyzeClauses(CLAUSE_CORPUS, CTX).findings) {
      expect(f.counselNote).toContain("have counsel review");
      expect(f.counselNote).toContain("California");
    }
  });

  it("falls back to a neutral phrase when no jurisdiction is known", () => {
    expect(counselNoteFor(null)).toContain("your jurisdiction");
    expect(counselNoteFor("   ")).toContain("your jurisdiction");
  });

  it("says plainly that it is not legal advice", () => {
    const d = analyzeClauses(CLAUSE_CORPUS, CTX).disclaimer;
    expect(d).toContain("not legal advice");
    expect(d).toContain("states no conclusion");
  });
});

describe("detection and severity ranking", () => {
  const analysis = analyzeClauses(CLAUSE_CORPUS, CTX);

  it("detects every rule in the corpus", () => {
    const ids = analysis.findings.map((f) => f.ruleId).sort();
    expect(ids).toEqual([
      "arbitration_class_waiver",
      "clawback",
      "exploding_offer",
      "ip_assignment",
      "non_compete",
      "notice_period",
      "pto_accrual_cap",
      "relocation_repayment",
      "severance",
    ]);
    expect(analysis.clausesReviewed).toBe(CLAUSE_CORPUS.length);
  });

  it("escalates a 24-month worldwide non-compete to critical", () => {
    const f = findingFor(CLAUSE_CORPUS, "non_compete")!;
    expect(f.severity).toBe("critical");
    expect(f.statedMonths).toBe(24);
    expect(f.escalations.join(" ")).toContain("No geographic limit");
    expect(f.observation).toContain("covenant");
  });

  it("escalates a class and jury waiver to critical", () => {
    const f = findingFor(CLAUSE_CORPUS, "arbitration_class_waiver")!;
    expect(f.severity).toBe("critical");
    expect(f.patternLabels).toContain("class_waiver");
    expect(f.patternLabels).toContain("jury_waiver");
  });

  it("escalates an unbounded, sole-discretion clawback to critical", () => {
    const f = findingFor(CLAUSE_CORPUS, "clawback")!;
    expect(f.severity).toBe("critical");
    expect(f.statedMonths).toBeNull();
    expect(f.escalations.join(" ")).toContain("No time limit");
  });

  it("escalates an IP assignment that reaches prior and off-hours work", () => {
    const f = findingFor(CLAUSE_CORPUS, "ip_assignment")!;
    expect(f.severity).toBe("high");
    expect(f.escalations.join(" ")).toContain("before this role began");
    expect(f.whatToAsk).toContain("prior inventions");
  });

  it("treats severance that exists as good news and its absence as a gap", () => {
    expect(findingFor(CLAUSE_CORPUS, "severance")!.severity).toBe("good");
    const none = findingFor([{ id: "x", text: "You are an at-will employee and no severance is payable." }], "severance")!;
    expect(none.severity).toBe("medium");
    expect(none.observation).toContain("none is provided");
    expect(none.whatToAsk).toContain("severance floor");
  });

  it("raises a 90-day notice period above the baseline", () => {
    expect(findingFor(CLAUSE_CORPUS, "notice_period")!.severity).toBe("medium");
    const short = findingFor([{ id: "x", text: "Please provide 14 days' written notice of resignation." }], "notice_period")!;
    expect(short.severity).toBe("low");
  });

  it("raises a use-it-or-lose-it PTO cap above the baseline", () => {
    const f = findingFor(CLAUSE_CORPUS, "pto_accrual_cap")!;
    expect(f.severity).toBe("medium");
    expect(f.escalations.join(" ")).toContain("forfeited");
  });

  it("raises a full, 24-month relocation repayment", () => {
    const f = findingFor(CLAUSE_CORPUS, "relocation_repayment")!;
    expect(f.severity).toBe("high");
    expect(f.escalations.join(" ")).toContain("rather than prorated");
  });

  it("escalates a decision deadline by how little time is actually left", () => {
    const base = findingFor(CLAUSE_CORPUS, "exploding_offer")!;
    expect(base.severity).toBe("medium");
    const tight = findingFor(CLAUSE_CORPUS, "exploding_offer", { state: "CA", daysToDecide: 2 })!;
    expect(tight.severity).toBe("high");
    const brutal = findingFor(CLAUSE_CORPUS, "exploding_offer", { state: "CA", daysToDecide: 1 })!;
    expect(brutal.severity).toBe("critical");
    expect(brutal.whatToAsk).toContain("not a fact of nature");
  });

  it("sorts findings worst-first and reports the overall severity", () => {
    const ranks = analysis.findings.map((f) => SEVERITY_RANK[f.severity]);
    for (let i = 1; i < ranks.length; i++) expect(ranks[i]!).toBeGreaterThanOrEqual(ranks[i - 1]!);
    expect(analysis.overallSeverity).toBe("critical");
    expect(analysis.severityCounts.critical).toBeGreaterThanOrEqual(3);
    expect(analysis.severityCounts.good).toBe(1);
  });

  it("returns nothing at all for text with no reviewable clauses", () => {
    const empty = analyzeClauses([{ id: "x", text: "We are delighted to welcome you to the team." }], CTX);
    expect(empty.findings).toHaveLength(0);
    expect(empty.overallSeverity).toBeNull();
  });
});

describe("determinism", () => {
  it("is invariant to the order the clauses arrive in", () => {
    const forward = analyzeClauses(CLAUSE_CORPUS, CTX);
    const reversed = analyzeClauses([...CLAUSE_CORPUS].reverse(), CTX);
    expect(JSON.stringify(reversed)).toBe(JSON.stringify(forward));
  });

  it("gives the same answer on repeated runs — no leaked regex state", () => {
    // A shared /g/ literal carries lastIndex between calls; that would make the
    // second run of the same input disagree with the first.
    const a = analyzeClauses(CLAUSE_CORPUS, CTX);
    const b = analyzeClauses(CLAUSE_CORPUS, CTX);
    const c = analyzeClauses(CLAUSE_CORPUS, CTX);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(JSON.stringify(c)).toBe(JSON.stringify(a));
  });

  it("collapses repeated mentions of one rule into a single finding with many spans", () => {
    const analysis = analyzeClauses(
      [
        { id: "a", text: "Arbitration applies to all disputes." },
        { id: "b", text: "The arbitration shall be administered under the applicable rules." },
        { id: "c", text: "Nothing limits the arbitration provision." },
      ],
      CTX,
    );
    const f = analysis.findings.find((x) => x.ruleId === "arbitration_class_waiver")!;
    expect(analysis.findings).toHaveLength(1);
    expect(f.spans).toHaveLength(3);
    expect(f.spans.map((s) => s.clauseId)).toEqual(["a", "b", "c"]);
  });

  it("exposes every rule by id", () => {
    for (const r of RULES) expect(ruleById(r.id)!.title).toBe(r.title);
  });
});

describe("duration extraction", () => {
  it("reads digits and words, in days, weeks, months and years", () => {
    expect(extractDurations("24 months").maxMonths).toBe(24);
    expect(extractDurations("twenty-four months").maxMonths).toBe(24);
    expect(extractDurations("two years").maxMonths).toBe(24);
    expect(extractDurations("90 days").maxDays).toBe(90);
    expect(extractDurations("six weeks").maxDays).toBe(42);
  });

  it("takes the longest duration when several appear", () => {
    const d = extractDurations("30 days after the 18 month restricted period and one year of notice");
    expect(d.maxMonths).toBe(18);
  });

  it("returns null when no duration is stated — which is itself a finding", () => {
    expect(extractDurations("the Company may recover such amounts")).toEqual({
      maxDays: null,
      maxMonths: null,
    });
  });
});
