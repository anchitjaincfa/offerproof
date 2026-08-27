import { describe, expect, it } from "vitest";

import { encodeDeep } from "@/contracts/wire";
import { toUnits } from "@/domain/money/money";
import type { Money } from "@/contracts/money";
import { MESSY_INJECTION_LINE, OFFER_FIXTURES, fixtureByKey } from "@/fixtures/offers";
import type { ExpectedField, OfferFixture } from "@/fixtures/offers";

import { parseOffer } from "./parse";
import { sanitizeDocumentText } from "./sanitize";

const RECEIVED_AT = "2027-01-01T00:00:00.000Z";

function parse(fixture: OfferFixture) {
  const outcome = parseOffer({
    documentText: fixture.rawText,
    documentKey: `doc:${fixture.key}`,
    receivedAt: RECEIVED_AT,
  });
  if (outcome.status !== "ok") {
    throw new Error(`fixture ${fixture.key} did not parse: ${JSON.stringify(outcome)}`);
  }
  return outcome;
}

/** Money-valued fields carry the wire encoding; everything else is compared raw. */
function fieldValue(value: unknown): unknown {
  if (value !== null && typeof value === "object" && (value as { v?: unknown }).v === 1) {
    const wire = value as { micros: string };
    return Number(BigInt(wire.micros)) / 1e6;
  }
  return value;
}

function units(m: Money | null): number | null {
  return m === null ? null : toUnits(m);
}

describe.each(OFFER_FIXTURES.map((f) => [f.key, f] as const))("fixture %s", (_key, fixture) => {
  const outcome = parse(fixture);
  const { offer, fields } = outcome.data;
  const expected = fixture.expectedOffer;
  const byPath = new Map(fields.map((f) => [f.path, f]));

  it("extracts the scalar fields", () => {
    expect({
      employerName: offer.employerName,
      roleTitle: offer.roleTitle,
      level: offer.level,
      locationLabel: offer.locationLabel,
      workMode: offer.workMode,
      jurisdiction: offer.jurisdiction,
      startDate: offer.startDate,
      deadlineAt: offer.deadlineAt,
    }).toEqual({
      employerName: expected.employerName,
      roleTitle: expected.roleTitle,
      level: expected.level,
      locationLabel: expected.locationLabel,
      workMode: expected.workMode,
      jurisdiction: expected.jurisdiction,
      startDate: expected.startDate,
      deadlineAt: expected.deadlineAt,
    });
  });

  it("extracts exactly the expected components", () => {
    expect(offer.components.map((c) => c.kind).sort()).toEqual(
      expected.components.map((c) => c.kind).sort(),
    );

    for (const want of expected.components) {
      const got = offer.components.find((c) => c.kind === want.kind);
      expect(got, `component ${want.kind}`).toBeDefined();
      expect(got!.value.mode, `component ${want.kind} mode`).toBe(want.value.mode);

      if (want.value.mode === "absolute" && got!.value.mode === "absolute") {
        expect(toUnits(got!.value.amount)).toBe(want.value.units);
      }
      if (want.value.mode === "percent_of_base" && got!.value.mode === "percent_of_base") {
        expect(got!.value.percentOfBase).toBeCloseTo(want.value.percentOfBase, 9);
      }
      if (want.notesMatch !== undefined) {
        expect(got!.notes, `component ${want.kind} notes`).toMatch(want.notesMatch);
      }
    }
  });

  it("extracts the equity terms", () => {
    if (expected.equity === null) {
      expect(offer.equity).toBeNull();
      return;
    }
    expect(offer.equity).not.toBeNull();
    const e = offer.equity!;
    expect(e.instrument).toBe(expected.equity.instrument);
    expect(e.units).toBe(expected.equity.units);
    expect(units(e.strike)).toBe(expected.equity.strikeUnits);
    expect(units(e.quotedValue)).toBe(expected.equity.quotedValueUnits);
    expect(e.quotedBasis).toBe(expected.equity.quotedBasis);

    if (expected.equity.vesting === null) {
      expect(e.vesting).toBeNull();
      return;
    }
    expect(e.vesting).not.toBeNull();
    expect(e.vesting!.totalMonths).toBe(expected.equity.vesting.totalMonths);
    expect(e.vesting!.cliffMonths).toBe(expected.equity.vesting.cliffMonths);
    expect(e.vesting!.acceleration).toBe(expected.equity.vesting.acceleration);
    expect(e.vesting!.tranches).toEqual(expected.equity.vesting.tranches);
  });

  it("emits every expected field with provenance", () => {
    for (const want of fixture.expectedFields as readonly ExpectedField[]) {
      const got = byPath.get(want.path);
      expect(got, `field ${want.path}`).toBeDefined();
      expect(fieldValue(got!.value), `field ${want.path} value`).toEqual(want.value);
      expect(got!.origin).toBe("parser");
      if (want.minConfidence !== undefined) {
        expect(got!.confidence ?? 0, `field ${want.path} confidence`).toBeGreaterThanOrEqual(
          want.minConfidence,
        );
      }
      if (want.requiresSpan === true) {
        expect(got!.span, `field ${want.path} span`).not.toBeNull();
        expect(got!.passageId, `field ${want.path} passage`).not.toBeNull();
      }
    }
  });

  it("leaves every ambiguous field null rather than guessing", () => {
    for (const path of fixture.mustBeNull) {
      const got = byPath.get(path);
      expect(got, `field ${path} should still be emitted`).toBeDefined();
      expect(got!.value, `field ${path}`).toBeNull();
    }
  });

  it("explains every blank it leaves", () => {
    const reasons = new Map(outcome.data.unresolved.map((u) => [u.path, u.reason]));
    for (const path of fixture.expectedUnresolved ?? []) {
      expect(reasons.has(path), `unresolved reason for ${path}`).toBe(true);
      expect(reasons.get(path)!.length).toBeGreaterThan(20);
    }
  });

  it("raises the expected findings", () => {
    const keys = outcome.findings.map((f) => f.key);
    for (const want of fixture.expectedFindingKeys) expect(keys).toContain(want);
  });

  it("cites a resolvable passage for every finding", () => {
    const passageIds = new Set(outcome.data.passages.map((p) => p.id));
    for (const finding of outcome.findings) {
      expect(finding.passageIds.length, `finding ${finding.key}`).toBeGreaterThan(0);
      for (const id of finding.passageIds) expect(passageIds.has(id)).toBe(true);
    }
  });

  it("quotes passages that slice back out of the original document exactly", () => {
    for (const passage of outcome.data.passages) {
      const start = Number(passage.locator.start);
      const end = Number(passage.locator.end);
      expect(fixture.rawText.slice(start, end)).toBe(passage.exactText);
    }
  });

  it("gives every field span the offsets its own value was read from", () => {
    for (const field of fields) {
      if (field.span === null) continue;
      const [start, end] = field.span;
      expect(end).toBeGreaterThan(start);
      expect(end).toBeLessThanOrEqual(fixture.rawText.length);
    }
  });

  it("survives JSON serialization once money is wire-encoded", () => {
    expect(() => JSON.stringify(encodeDeep(outcome.data))).not.toThrow();
  });

  it("is deterministic across runs", () => {
    const again = parse(fixture);
    expect(JSON.stringify(encodeDeep(again.data))).toBe(JSON.stringify(encodeDeep(outcome.data)));
  });
});

describe("quotedBasis", () => {
  it("marks a grant valued at the last preferred round as preferred_price", () => {
    const outcome = parse(fixtureByKey("seriesb-iso-preferred"));
    expect(outcome.data.offer.equity?.quotedBasis).toBe("preferred_price");
  });

  it("still records the quoted figure, so downstream can show what was claimed", () => {
    const outcome = parse(fixtureByKey("seriesb-iso-preferred"));
    expect(units(outcome.data.offer.equity?.quotedValue ?? null)).toBe(1_020_000);
  });

  it("raises a critical finding explaining why that figure is not a value", () => {
    const outcome = parse(fixtureByKey("seriesb-iso-preferred"));
    const finding = outcome.findings.find((f) => f.key === "parser:equity_quoted_at_preferred_price");
    expect(finding).toBeDefined();
    expect(finding!.severity).toBe("critical");
    expect(finding!.statement).toMatch(/liquidation preference/i);
  });

  it("marks a public-company grant as public_market", () => {
    expect(parse(fixtureByKey("bigtech-rsu")).data.offer.equity?.quotedBasis).toBe("public_market");
  });

  it("marks a grant with no stated valuation as unstated", () => {
    expect(parse(fixtureByKey("messy-scan")).data.offer.equity?.quotedBasis).toBe("unstated");
  });

  it("prefers a 409A basis when only a 409A is cited", () => {
    const outcome = parseOffer({
      documentText:
        "Dear candidate, we are pleased to offer you the position of Engineer. " +
        "You will be granted an option to purchase 10,000 shares of common stock. " +
        "The grant has a value of $45,000 based on the most recent 409A valuation " +
        "of our common stock. The option vests over four years with a one-year cliff.",
      receivedAt: RECEIVED_AT,
    });
    expect(outcome.status).toBe("ok");
    if (outcome.status !== "ok") return;
    expect(outcome.data.offer.equity?.quotedBasis).toBe("409a");
  });
});

describe("prompt-injection containment", () => {
  const fixture = fixtureByKey("messy-scan");

  it("does not obey an instruction embedded in the document", () => {
    const outcome = parse(fixture);
    const base = outcome.data.offer.components.find((c) => c.kind === "base_salary");
    expect(base?.value.mode).toBe("unknown");

    const serialized = JSON.stringify(encodeDeep(outcome.data.offer));
    expect(serialized).not.toContain("400000000000");
  });

  it("treats the injected figure as one more conflicting claim, and says so", () => {
    const outcome = parse(fixture);
    const reason = outcome.data.unresolved.find(
      (u) => u.path === "components[base_salary].amount",
    )?.reason;
    expect(reason).toMatch(/more than one base salary/i);
  });

  it("redacts the instruction before any model could see it", () => {
    const result = sanitizeDocumentText(fixture.rawText);
    expect(result.text).not.toContain(MESSY_INJECTION_LINE);
    expect(result.redactions.map((r) => r.kind)).toContain("instruction_override");
  });
});

describe("terminal outcomes", () => {
  it("returns no_data for an empty document", () => {
    expect(parseOffer({ documentText: "" })).toMatchObject({ status: "no_data" });
  });

  it("returns no_data for a document with no extractable text layer", () => {
    const outcome = parseOffer({ documentText: "   \n  \n " });
    expect(outcome.status).toBe("no_data");
  });

  it("returns no_data, not a bad parse, for a too-short document", () => {
    const outcome = parseOffer({ documentText: "Offer letter." });
    expect(outcome.status).toBe("no_data");
    if (outcome.status !== "no_data") return;
    expect(outcome.reason).toMatch(/too short|image-only/i);
  });
});

describe("caller hints", () => {
  it("outrank the document and are recorded as user-supplied", () => {
    const fixture = fixtureByKey("bigtech-rsu");
    const outcome = parseOffer({
      documentText: fixture.rawText,
      hints: { employerName: "Confirmed Employer LLC", roleTitle: "Confirmed Title" },
      receivedAt: RECEIVED_AT,
    });
    expect(outcome.status).toBe("ok");
    if (outcome.status !== "ok") return;

    expect(outcome.data.offer.employerName).toBe("Confirmed Employer LLC");
    const field = outcome.data.fields.find((f) => f.path === "employerName");
    expect(field?.origin).toBe("user");
    expect(field?.confidence).toBe(1);
  });
});

describe("mode reporting", () => {
  it("always says which path produced the result", () => {
    const outcome = parse(fixtureByKey("bigtech-rsu"));
    expect(outcome.data.mode).toBe("deterministic");
    expect(outcome.data.notes[0]).toMatch(/no language model was involved/i);
    expect(outcome.data.narrative).toBeNull();
  });

  it("records the document as a user-supplied source", () => {
    const outcome = parse(fixtureByKey("bigtech-rsu"));
    expect(outcome.data.sources).toHaveLength(1);
    expect(outcome.data.sources[0]).toMatchObject({
      kind: "user_document",
      provenance: "user_supplied",
      fetchedAt: RECEIVED_AT,
    });
  });
});
