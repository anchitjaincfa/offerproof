import { describe, expect, it } from "vitest";
import { money } from "@/domain/money/money";
import { encodeMoney } from "@/contracts/wire";
import type { Passage } from "@/contracts/evidence";
import {
  bytesEqual,
  makeSnapshot,
  passageFromSpan,
  sha256Hex,
  utf8Bytes,
  verifyPassageAgainstSnapshot,
} from "@/evidence/snapshot";
import { classifyProvenance, isDeliverableForMaterialClaim } from "@/evidence/provenance";
import { validateCitation } from "@/evidence/citation";
import { acceptedRenderings, validateNumberTrace } from "@/evidence/numberTrace";
import type { Calculation, Claim } from "@/evidence/claim";
import { asMoney } from "@/evidence/claim";

const CONTENT =
  "On April 24, 2026, Scott Gawel resigned from the position of principal accounting officer.\n" +
  "The total expected cost of the plan was $ 2.2 billion.";

function snap() {
  return makeSnapshot({
    key: "sec-edgar:0000050863:test",
    kind: "sec_edgar",
    canonicalUri: "https://www.sec.gov/Archives/edgar/data/50863/test.htm",
    publisher: "SEC EDGAR",
    publishedAt: "2026-04-24",
    content: CONTENT,
    retrievalMode: "captured",
    fetchedAt: "2026-08-27T00:00:00.000Z",
  });
}

function claimOf(partial: Partial<Claim>): Claim {
  return {
    id: "c1",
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

describe("snapshot", () => {
  it("hashes content deterministically and freezes the record", () => {
    const a = snap();
    const b = snap();
    expect(a.contentSha256).toBe(b.contentSha256);
    expect(a.contentSha256).toBe(sha256Hex(CONTENT));
    expect(a.byteLength).toBe(utf8Bytes(CONTENT).length);
  });

  it("cuts passages by offset so exactText matches the snapshot by construction", () => {
    const s = snap();
    const start = CONTENT.indexOf("Scott Gawel");
    const p = passageFromSpan(s, "p1", start, start + "Scott Gawel resigned".length);
    expect(p.exactText).toBe("Scott Gawel resigned");
    expect(verifyPassageAgainstSnapshot(p, s)).toBe(true);
  });

  it("rejects a passage whose exactText was edited after extraction", () => {
    const s = snap();
    const start = CONTENT.indexOf("Scott Gawel");
    const p = passageFromSpan(s, "p1", start, start + 20);
    const tampered: Passage = { ...p, exactText: p.exactText.replace("Scott", "Sarah") };
    expect(verifyPassageAgainstSnapshot(tampered, s)).toBe(false);
  });

  it("refuses out-of-bounds spans", () => {
    expect(() => passageFromSpan(snap(), "p", 0, CONTENT.length + 10)).toThrow(RangeError);
  });
});

describe("classifyProvenance", () => {
  it("keeps a verbatim capture of a real filing public_real", () => {
    expect(classifyProvenance({ kind: "sec_edgar", retrievalMode: "captured" })).toBe("public_real");
    expect(classifyProvenance({ kind: "sec_edgar", retrievalMode: "live" })).toBe("public_real");
  });

  it("marks anything we authored as simulated, however realistic", () => {
    expect(classifyProvenance({ kind: "state_warn", retrievalMode: "synthetic" })).toBe("simulated");
  });

  it("marks anything the user handed us as user_supplied", () => {
    expect(classifyProvenance({ kind: "user_document", retrievalMode: "live" })).toBe("user_supplied");
    expect(classifyProvenance({ kind: "internal_ledger", retrievalMode: "captured" })).toBe("user_supplied");
  });

  it("blocks simulated evidence from backing a material claim unless opted in", () => {
    expect(isDeliverableForMaterialClaim("simulated")).toBe(false);
    expect(isDeliverableForMaterialClaim("simulated", true)).toBe(true);
    expect(isDeliverableForMaterialClaim("public_real")).toBe(true);
  });
});

describe("validateCitation", () => {
  const s = snap();
  const start = CONTENT.indexOf("Scott Gawel");
  const passage = passageFromSpan(s, "p1", start, start + "Scott Gawel resigned".length);

  it("accepts a byte-exact quote and a byte-exact sub-span", () => {
    expect(validateCitation(claimOf({ quotes: [{ passageId: "p1", text: "Scott Gawel resigned" }] }), [passage]).ok).toBe(true);
    expect(validateCitation(claimOf({ quotes: [{ passageId: "p1", text: "Gawel resigned" }] }), [passage]).ok).toBe(true);
  });

  it("rejects a quote whose number or wording was altered", () => {
    const r = validateCitation(claimOf({ quotes: [{ passageId: "p1", text: "Scott Gawel retired" }] }), [passage]);
    expect(r.ok).toBe(false);
    expect(r.failures[0].reason).toBe("quote_not_byte_matching");
  });

  it("rejects a whitespace-normalized near-match — byte-exact means byte-exact", () => {
    const r = validateCitation(claimOf({ quotes: [{ passageId: "p1", text: "Scott  Gawel resigned" }] }), [passage]);
    expect(r.ok).toBe(false);
  });

  it("rejects a citation to a passage that is not in the set", () => {
    const r = validateCitation(claimOf({ passageIds: ["ghost"] }), [passage]);
    expect(r.failures[0].reason).toBe("passage_not_found");
  });

  it("compares bytes, not code units", () => {
    expect(bytesEqual(utf8Bytes("café"), utf8Bytes("café"))).toBe(true);
    expect(bytesEqual(utf8Bytes("café"), utf8Bytes("cafe"))).toBe(false);
  });
});

describe("validateNumberTrace", () => {
  const calc: Calculation = {
    id: "strategy:anchor",
    label: "anchor",
    policyVersion: "1.0.0",
    inputs: {},
    outputs: { requestedBaseSalary: money(190_000), lambda: 0.5 },
  };

  it("accepts a number that resolves to a calculation output", () => {
    const c = claimOf({
      text: "Base salary to request: $190,000.",
      numbers: [{ rendered: "$190,000", calculationId: "strategy:anchor", outputPath: "requestedBaseSalary" }],
    });
    expect(validateNumberTrace(c, [calc]).ok).toBe(true);
  });

  it("decodes MoneyWireV1 rather than string-comparing a serialized amount", () => {
    const wireCalc: Calculation = {
      ...calc,
      outputs: { requestedBaseSalary: encodeMoney(money(190_000)), lambda: 0.5 },
    };
    const c = claimOf({
      text: "Base salary to request: $190,000.",
      numbers: [{ rendered: "$190,000", calculationId: "strategy:anchor", outputPath: "requestedBaseSalary" }],
    });
    expect(validateNumberTrace(c, [wireCalc]).ok).toBe(true);
    expect(asMoney(encodeMoney(money(190_000)))?.micros).toBe(money(190_000).micros);
  });

  it("fails a number pointed at a calculation that does not exist", () => {
    const c = claimOf({
      text: "Base salary to request: $190,000.",
      numbers: [{ rendered: "$190,000", calculationId: "nope", outputPath: "requestedBaseSalary" }],
    });
    expect(validateNumberTrace(c, [calc]).failures[0].reason).toBe("unknown_calculation");
  });

  it("fails a number pointed at an output path that does not exist", () => {
    const c = claimOf({
      text: "Base salary to request: $190,000.",
      numbers: [{ rendered: "$190,000", calculationId: "strategy:anchor", outputPath: "ghost" }],
    });
    expect(validateNumberTrace(c, [calc]).failures[0].reason).toBe("unknown_output_path");
  });

  it("fails a number whose rendering does not match the traced value", () => {
    const c = claimOf({
      text: "Base salary to request: $210,000.",
      numbers: [{ rendered: "$210,000", calculationId: "strategy:anchor", outputPath: "requestedBaseSalary" }],
    });
    expect(validateNumberTrace(c, [calc]).failures[0].reason).toBe("rendered_value_mismatch");
  });

  it("reports a number in the prose that was never declared", () => {
    const c = claimOf({ text: "The team grew by 47 people last year." });
    const r = validateNumberTrace(c, [calc]);
    expect(r.ok).toBe(false);
    expect(r.untraced).toContain("47");
  });

  it("does not mistake dates for quantities", () => {
    const c = claimOf({ text: "Disclosed in the filing of 2026-05-04, and again on June 27, 2026 in Q2." });
    expect(validateNumberTrace(c, [calc]).untraced).toEqual([]);
  });

  it("does not mistake SEC identifiers for quantities", () => {
    const c = claimOf({
      text:
        "Restructuring charges were disclosed under Item 5.02 of the 10-Q filed 2026-07-24 " +
        "(accession 0000050863-26-000157), see Note 6.",
    });
    expect(validateNumberTrace(c, [calc]).untraced).toEqual([]);
  });

  it("still catches a real quantity hiding next to an identifier", () => {
    const c = claimOf({ text: "The 10-Q discloses a charge of $4,240 million." });
    expect(validateNumberTrace(c, [calc]).untraced).toContain("$4,240");
  });

  it("accepts a number that appears verbatim in a supporting passage", () => {
    const s = snap();
    const start = CONTENT.indexOf("$ 2.2 billion");
    const p = passageFromSpan(s, "p2", start, start + "$ 2.2 billion".length);
    const c = claimOf({
      text: "The filing states a total expected cost of $ 2.2 billion.",
      passageIds: ["p2"],
    });
    expect(validateNumberTrace(c, [calc], [p]).ok).toBe(true);
  });

  it("offers compact and long renderings of the same amount", () => {
    const r = acceptedRenderings(money(190_000));
    expect(r).toContain("$190,000");
    expect(r).toContain("$190K");
  });
});
