import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { fixtureByKey } from "@/fixtures/offers";

import { composeSummary, narrateOffer, narrationAvailable, preservesFigures } from "./narrate";
import { parseOffer } from "./parse";

const KEYS = ["AI_GATEWAY_API_KEY", "ANTHROPIC_API_KEY"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function parsed(key: string) {
  const outcome = parseOffer({ documentText: fixtureByKey(key).rawText, receivedAt: "2027-01-01T00:00:00.000Z" });
  if (outcome.status !== "ok") throw new Error("fixture did not parse");
  return outcome.data;
}

describe("with no model key configured", () => {
  it("reports that narration is unavailable", () => {
    expect(narrationAvailable()).toBe(false);
  });

  it("still returns a genuinely useful summary", async () => {
    const data = parsed("bigtech-rsu");
    const result = await narrateOffer({ offer: data.offer, unresolved: data.unresolved });

    expect(result.mode).toBe("deterministic");
    expect(result.text).toContain("Meridian Grove Technologies, Inc.");
    expect(result.text).toContain("Staff Software Engineer");
    expect(result.text).toContain("$245,000");
    expect(result.text).toMatch(/4,200 restricted stock units/);
  });

  it("says which mode ran and how to enable the other one", async () => {
    const data = parsed("bigtech-rsu");
    const result = await narrateOffer({ offer: data.offer, unresolved: data.unresolved });
    expect(result.note).toMatch(/no language model is configured/i);
    expect(result.note).toMatch(/AI_GATEWAY_API_KEY/);
  });

  it("never throws or returns empty text", async () => {
    for (const key of ["bigtech-rsu", "seriesb-iso-preferred", "sales-quota", "messy-scan"]) {
      const data = parsed(key);
      const result = await narrateOffer({ offer: data.offer, unresolved: data.unresolved });
      expect(result.text.length).toBeGreaterThan(80);
    }
  });
});

describe("composeSummary", () => {
  it("refuses to state an equity value quoted at the preferred price", () => {
    const data = parsed("seriesb-iso-preferred");
    const summary = composeSummary(data.offer, data.unresolved);
    expect(summary).toMatch(/preferred\s+share\s+price/i);
    expect(summary).toMatch(/no\s+equity\s+value\s+is\s+carried\s+forward/i);
    expect(summary).not.toContain("$1,020,000");
  });

  it("names the fields it left blank instead of quietly omitting them", () => {
    const data = parsed("messy-scan");
    const summary = composeSummary(data.offer, data.unresolved);
    expect(summary).toMatch(/left blank rather than guessed/i);
    expect(summary).toContain("components[base_salary].amount");
  });

  it("says base salary could not be read rather than inventing one", () => {
    const data = parsed("messy-scan");
    expect(composeSummary(data.offer, data.unresolved)).toMatch(/could not be read/i);
  });
});

describe("preservesFigures", () => {
  it("accepts a rewrite that keeps every figure", () => {
    expect(preservesFigures("Base is $245,000 and bonus 20%.", "The base sits at $245,000, with a 20% bonus.")).toBe(true);
  });

  it("rejects a rewrite that changes a figure", () => {
    expect(preservesFigures("Base is $245,000.", "Base is $254,000.")).toBe(false);
  });

  it("rejects a rewrite that drops a figure", () => {
    expect(preservesFigures("Base is $245,000 and bonus 20%.", "Base is $245,000.")).toBe(false);
  });

  it("rejects a rewrite that invents a figure", () => {
    expect(preservesFigures("Base is $245,000.", "Base is $245,000, worth $1,000,000 over 4 years.")).toBe(false);
  });

  it("ignores thousands separators when comparing", () => {
    expect(preservesFigures("Base is $245,000.", "Base is $245000.")).toBe(true);
  });
});
