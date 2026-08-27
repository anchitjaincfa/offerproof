import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { evaluateFence, isLeaseExpired, leaseDeadline, type LeaseState } from "./fence";

const NOW = new Date("2026-08-27T12:00:00Z");
const TOKEN = "lease-token-a";

function running(overrides: Partial<LeaseState> = {}): LeaseState {
  return {
    state: "running",
    leaseToken: TOKEN,
    leaseUntil: new Date(NOW.getTime() + 30_000),
    ...overrides,
  };
}

describe("evaluateFence", () => {
  it("accepts a live lease held by this worker", () => {
    expect(evaluateFence(running(), { leaseToken: TOKEN, now: NOW })).toEqual({ ok: true });
  });

  it("THE ZOMBIE CASE: the token still matches but the lease has expired", () => {
    // This is the exact window a token-only check leaves open:
    //   t0   worker A claims, lease_until = t0 + 60s
    //   t60  the lease lapses; no reaper has run and nobody has re-claimed,
    //        so the row STILL says state='running', lease_token=T1
    //   t61  A wakes up and writes. `lease_token = T1` matches.
    // Without `lease_until > now` that write lands, and nothing notices.
    const lapsed = running({ leaseUntil: new Date(NOW.getTime() - 1) });

    expect(evaluateFence(lapsed, { leaseToken: TOKEN, now: NOW })).toEqual({
      ok: false,
      reason: "lease_expired",
    });
  });

  it("rejects at the exact instant of expiry, not a millisecond later", () => {
    const atBoundary = running({ leaseUntil: NOW });
    expect(evaluateFence(atBoundary, { leaseToken: TOKEN, now: NOW })).toEqual({
      ok: false,
      reason: "lease_expired",
    });
  });

  it("rejects a stale token after a replacement has re-claimed", () => {
    const reclaimed = running({ leaseToken: "lease-token-b" });
    expect(evaluateFence(reclaimed, { leaseToken: TOKEN, now: NOW })).toEqual({
      ok: false,
      reason: "token_mismatch",
    });
  });

  it("rejects a write to a step that is no longer running", () => {
    for (const state of ["ready", "succeeded", "failed", "dead", "cancelled"]) {
      expect(evaluateFence(running({ state }), { leaseToken: TOKEN, now: NOW })).toEqual({
        ok: false,
        reason: "not_running",
      });
    }
  });

  it("rejects a running row that somehow carries no lease", () => {
    expect(evaluateFence(running({ leaseToken: null }), { leaseToken: TOKEN, now: NOW })).toEqual({
      ok: false,
      reason: "no_lease",
    });
    expect(evaluateFence(running({ leaseUntil: null }), { leaseToken: TOKEN, now: NOW })).toEqual({
      ok: false,
      reason: "no_lease",
    });
  });

  it("rejects a missing row", () => {
    expect(evaluateFence(null, { leaseToken: TOKEN, now: NOW })).toEqual({
      ok: false,
      reason: "not_running",
    });
  });

  it("demonstrates that a token-only check would have accepted the zombie", () => {
    const lapsed = running({ leaseUntil: new Date(NOW.getTime() - 1) });
    const tokenOnly = lapsed.state === "running" && lapsed.leaseToken === TOKEN;

    expect(tokenOnly).toBe(true); // the simplification says yes
    expect(evaluateFence(lapsed, { leaseToken: TOKEN, now: NOW }).ok).toBe(false); // we say no
  });
});

describe("leaseDeadline", () => {
  it("computes from the current time, never from the previous deadline", () => {
    expect(leaseDeadline(NOW, 30_000).getTime()).toBe(NOW.getTime() + 30_000);
  });

  it("rejects a non-positive lease", () => {
    expect(() => leaseDeadline(NOW, 0)).toThrow(RangeError);
  });
});

describe("isLeaseExpired", () => {
  it("only ever considers running rows", () => {
    expect(isLeaseExpired(running({ state: "ready" }), new Date(NOW.getTime() + 1e9))).toBe(false);
  });

  it("treats a running row with no deadline as reapable", () => {
    expect(isLeaseExpired(running({ leaseUntil: null }), NOW)).toBe(true);
  });

  it("is not the inverse of the fence: a row can be reapable and a zombie still blocked", () => {
    const lapsed = running({ leaseUntil: new Date(NOW.getTime() - 1) });
    expect(isLeaseExpired(lapsed, NOW)).toBe(true);
    expect(evaluateFence(lapsed, { leaseToken: TOKEN, now: NOW }).ok).toBe(false);
  });
});

describe("the real UPDATE keeps all three fence conditions", () => {
  // Strip comments before asserting. These guards are about the SQL that actually
  // executes; a comment explaining WHY we avoid a construct must not read as a use
  // of it. (This bit: the previous version failed on its own explanatory note.)
  const stripComments = (src: string) =>
    src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

  const steps = stripComments(
    readFileSync(fileURLToPath(new URL("./steps.ts", import.meta.url)), "utf8"),
  );
  const outbox = stripComments(
    readFileSync(fileURLToPath(new URL("./outbox.ts", import.meta.url)), "utf8"),
  );

  it("fences step writes on state, token, AND deadline", () => {
    expect(steps).toContain(`eq(researchSteps.state, "running")`);
    expect(steps).toContain("eq(researchSteps.leaseToken, leaseToken)");
    expect(steps).toContain("leaseUntil} > clock_timestamp()");
  });

  it("fences outbox writes the same way", () => {
    expect(outbox).toContain(`eq(outboxMessages.state, "sending")`);
    expect(outbox).toContain("eq(outboxMessages.leaseToken, leaseToken)");
    expect(outbox).toContain("leaseUntil} > clock_timestamp()");
  });

  it("compares the deadline against DATABASE time, never a caller-supplied Date", () => {
    // A worker that builds `now` just before expiry and whose statement reaches
    // Postgres just after would still satisfy `lease_until > supplied_old_now`,
    // and would complete a step it no longer owns. Only the server clock closes
    // that window, so the injected-time form must not reappear in the predicate.
    expect(steps).not.toContain("leaseUntil} > ${now}");
    expect(outbox).not.toContain("leaseUntil} > ${now}");
    // And not CURRENT_TIMESTAMP either: that is TRANSACTION-START time, so a
    // transaction opened before expiry and then delayed still passes the fence.
    expect(steps).not.toContain("CURRENT_TIMESTAMP");
    expect(outbox).not.toContain("CURRENT_TIMESTAMP");
  });

  it("claims with FOR UPDATE SKIP LOCKED", () => {
    expect(steps).toContain("FOR UPDATE SKIP LOCKED");
    expect(outbox).toContain("FOR UPDATE SKIP LOCKED");
  });
});
