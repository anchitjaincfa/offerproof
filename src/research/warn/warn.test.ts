import { describe, expect, it } from "vitest";
import {
  createFixtureWarnAdapter,
  createUnwiredWarnAdapter,
  createWarnRegistry,
  searchWarn,
  snapshotWarnNotice,
} from "@/research/warn/adapters";
import { WARN_FIXTURES } from "@/research/warn/fixtures";
import { SourceNetworkDeniedError } from "@/research/edgar/http";

describe("WARN adapters", () => {
  it("finds notices for an employer across states", async () => {
    const registry = createWarnRegistry({ mode: "fixture" });
    const result = await searchWarn(registry, { employerName: "Northbay Analytics, Inc." });
    expect(result.notices.length).toBe(3);
    expect(new Set(result.notices.map((n) => n.state))).toEqual(new Set(["CA", "NY"]));
    expect(result.statesQueried).toContain("CA");
  });

  it("returns nothing for an employer with no notices, without erroring", async () => {
    const registry = createWarnRegistry({ mode: "fixture" });
    const result = await searchWarn(registry, { employerName: "Intel Corporation" });
    expect(result.notices).toEqual([]);
  });

  it("distinguishes 'we did not look' from 'we looked and found nothing'", async () => {
    const unwired = createUnwiredWarnAdapter("CO", "Colorado", "https://example.invalid");
    const result = await searchWarn([unwired], { employerName: "Anyone" });
    expect(result.statesQueried).toEqual([]);
    expect(result.statesUnavailable[0].state).toBe("CO");
    // Under SOURCE_NETWORK=deny the reason names the denial rather than pretending.
    expect(result.statesUnavailable[0].reason).toContain("SOURCE_NETWORK");
  });

  it("refuses the network when SOURCE_NETWORK=deny", async () => {
    const unwired = createUnwiredWarnAdapter("CO", "Colorado", "https://example.invalid");
    await expect(unwired.search({ employerName: "x" })).rejects.toBeInstanceOf(SourceNetworkDeniedError);
  });

  it("marks authored fixture records as simulated, never as public records", () => {
    const notice = WARN_FIXTURES[0].notices[0];
    const snap = snapshotWarnNotice(notice, WARN_FIXTURES[0].publisher);
    expect(snap.retrievalMode).toBe("synthetic");
    expect(snap.ref.provenance).toBe("simulated");
    expect(snap.ref.kind).toBe("state_warn");
  });

  it("quotes only the verbatim record line", async () => {
    const adapter = createFixtureWarnAdapter("CA");
    const [notice] = await adapter.search({ employerName: "Northbay Analytics" });
    const snap = snapshotWarnNotice(notice, adapter.publisher);
    expect(snap.content).toBe(notice.recordText);
    expect(snap.content).toContain(notice.noticeDate);
  });

  it("points every fixture at the real state publication URL", () => {
    for (const set of WARN_FIXTURES) {
      for (const n of set.notices) {
        expect(n.sourceUrl).toMatch(/^https:\/\//);
      }
    }
  });

  it("does not source anything from a commercial aggregator", () => {
    const serialized = JSON.stringify(WARN_FIXTURES);
    expect(serialized).not.toContain("layoffs.fyi");
  });
});
