import { describe, expect, it } from "vitest";
import { pepperedDigest } from "./crypto";
import {
  MAGIC_LINK_TTL_MS,
  SESSION_ABSOLUTE_TTL_MS,
  evaluateCsrf,
  evaluateMagicLink,
  evaluateOperator,
  evaluateSession,
  magicLinkExpiryFrom,
  nextIdleExpiry,
  type MagicLinkRow,
  type SessionRow,
} from "./policy";

const NOW = new Date("2026-08-27T12:00:00Z");
const PEPPER = "p".repeat(48);

function link(overrides: Partial<MagicLinkRow> = {}): MagicLinkRow {
  return {
    id: "link-1",
    emailNormalized: "ada@example.com",
    userId: null,
    purpose: "login",
    redirectPath: "/engagements",
    expiresAt: new Date(NOW.getTime() + MAGIC_LINK_TTL_MS),
    consumedAt: null,
    ...overrides,
  };
}

describe("evaluateMagicLink", () => {
  it("accepts a fresh, unconsumed, matching link", () => {
    expect(evaluateMagicLink(link(), { purpose: "login", now: NOW })).toEqual({ ok: true });
  });

  it("REJECTS A REPLAY: a consumed link is never valid again", () => {
    const used = link({ consumedAt: new Date(NOW.getTime() - 1000) });
    expect(evaluateMagicLink(used, { purpose: "login", now: NOW })).toEqual({
      ok: false,
      reason: "already_consumed",
    });
  });

  it("rejects an expired link, including exactly at the boundary", () => {
    expect(evaluateMagicLink(link({ expiresAt: NOW }), { purpose: "login", now: NOW })).toEqual({
      ok: false,
      reason: "expired",
    });
    const stale = link({ expiresAt: new Date(NOW.getTime() - 1) });
    expect(evaluateMagicLink(stale, { purpose: "login", now: NOW })).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("rejects a link minted for a different purpose", () => {
    const other = link({ purpose: "email_change" });
    expect(evaluateMagicLink(other, { purpose: "login", now: NOW })).toEqual({
      ok: false,
      reason: "purpose_mismatch",
    });
  });

  it("rejects an unknown digest", () => {
    expect(evaluateMagicLink(null, { purpose: "login", now: NOW })).toEqual({
      ok: false,
      reason: "not_found",
    });
  });

  it("mints a 15-minute TTL", () => {
    expect(magicLinkExpiryFrom(NOW).getTime() - NOW.getTime()).toBe(15 * 60 * 1000);
  });
});

function session(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    id: "sess-1",
    userId: "user-1",
    csrfDigest: pepperedDigest("csrf", PEPPER),
    idleExpiresAt: new Date(NOW.getTime() + 60_000),
    absoluteExpiresAt: new Date(NOW.getTime() + SESSION_ABSOLUTE_TTL_MS),
    revokedAt: null,
    ...overrides,
  };
}

describe("evaluateSession", () => {
  it("accepts a live session", () => {
    expect(evaluateSession(session(), { now: NOW, userStatus: "active" })).toEqual({ ok: true });
  });

  it("rejects a revoked session even when both deadlines are in the future", () => {
    const revoked = session({ revokedAt: new Date(NOW.getTime() - 1) });
    expect(evaluateSession(revoked, { now: NOW })).toEqual({ ok: false, reason: "revoked" });
  });

  it("enforces idle expiry", () => {
    const idle = session({ idleExpiresAt: new Date(NOW.getTime() - 1) });
    expect(evaluateSession(idle, { now: NOW })).toEqual({ ok: false, reason: "idle_expired" });
  });

  it("enforces absolute expiry even when the session is being used constantly", () => {
    const old = session({
      idleExpiresAt: new Date(NOW.getTime() + 60_000),
      absoluteExpiresAt: new Date(NOW.getTime() - 1),
    });
    expect(evaluateSession(old, { now: NOW })).toEqual({ ok: false, reason: "absolute_expired" });
  });

  it("rejects a session whose user is no longer active", () => {
    expect(evaluateSession(session(), { now: NOW, userStatus: "suspended" })).toEqual({
      ok: false,
      reason: "user_inactive",
    });
  });

  it("clamps the slid idle deadline to the absolute ceiling", () => {
    const absolute = new Date(NOW.getTime() + 30_000);
    expect(nextIdleExpiry(NOW, absolute).getTime()).toBe(absolute.getTime());
  });

  it("slides normally when the ceiling is far away", () => {
    const absolute = new Date(NOW.getTime() + SESSION_ABSOLUTE_TTL_MS);
    const slid = nextIdleExpiry(NOW, absolute, 60_000);
    expect(slid.getTime()).toBe(NOW.getTime() + 60_000);
  });
});

describe("evaluateCsrf", () => {
  const good = pepperedDigest("token", PEPPER);
  const base = {
    method: "POST",
    expectedOrigin: "https://offerproof.example",
    originHeader: "https://offerproof.example",
    secFetchSite: "same-origin" as string | null,
    presentedCsrfDigest: good as string | null,
    sessionCsrfDigest: good as string | null,
  };

  it("accepts a well-formed same-origin mutation", () => {
    expect(evaluateCsrf(base)).toEqual({ ok: true });
  });

  it("does not gate safe methods", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      expect(
        evaluateCsrf({ ...base, method, presentedCsrfDigest: null, originHeader: null }),
      ).toEqual({ ok: true });
    }
  });

  it("REJECTS A MISSING CSRF TOKEN", () => {
    expect(evaluateCsrf({ ...base, presentedCsrfDigest: null })).toEqual({
      ok: false,
      reason: "missing_token",
    });
  });

  it("REJECTS A WRONG CSRF TOKEN", () => {
    const wrong = pepperedDigest("someone-elses-token", PEPPER);
    expect(evaluateCsrf({ ...base, presentedCsrfDigest: wrong })).toEqual({
      ok: false,
      reason: "token_mismatch",
    });
  });

  it("rejects a missing Origin rather than treating absence as consent", () => {
    expect(evaluateCsrf({ ...base, originHeader: null })).toEqual({
      ok: false,
      reason: "missing_origin",
    });
  });

  it("rejects a foreign Origin", () => {
    expect(evaluateCsrf({ ...base, originHeader: "https://evil.example" })).toEqual({
      ok: false,
      reason: "origin_mismatch",
    });
  });

  it("rejects a cross-site fetch when the browser tells us it is one", () => {
    expect(evaluateCsrf({ ...base, secFetchSite: "cross-site" })).toEqual({
      ok: false,
      reason: "cross_site",
    });
  });

  it("still requires the token when Sec-Fetch-Site is absent (older browsers)", () => {
    expect(evaluateCsrf({ ...base, secFetchSite: null })).toEqual({ ok: true });
    expect(evaluateCsrf({ ...base, secFetchSite: null, presentedCsrfDigest: null })).toEqual({
      ok: false,
      reason: "missing_token",
    });
  });

  it("rejects a mutation with no session at all", () => {
    expect(evaluateCsrf({ ...base, sessionCsrfDigest: null })).toEqual({
      ok: false,
      reason: "missing_session",
    });
  });
});

describe("evaluateOperator", () => {
  it("accepts a live reviewer grant", () => {
    expect(evaluateOperator([{ role: "reviewer", revokedAt: null }], "reviewer", NOW)).toEqual({
      ok: true,
    });
  });

  it("A REVOKED GRANT DENIES ACCESS", () => {
    const revoked = [{ role: "admin" as const, revokedAt: new Date(NOW.getTime() - 1) }];
    expect(evaluateOperator(revoked, "reviewer", NOW)).toEqual({ ok: false, reason: "revoked" });
  });

  it("honours a future-dated revocation until it lands", () => {
    const pending = [{ role: "admin" as const, revokedAt: new Date(NOW.getTime() + 60_000) }];
    expect(evaluateOperator(pending, "admin", NOW)).toEqual({ ok: true });
  });

  it("denies a user with no grant", () => {
    expect(evaluateOperator([], "reviewer", NOW)).toEqual({ ok: false, reason: "no_grant" });
  });

  it("lets admin satisfy a reviewer requirement but not the reverse", () => {
    expect(evaluateOperator([{ role: "admin", revokedAt: null }], "reviewer", NOW)).toEqual({
      ok: true,
    });
    expect(evaluateOperator([{ role: "reviewer", revokedAt: null }], "admin", NOW)).toEqual({
      ok: false,
      reason: "insufficient_role",
    });
  });

  it("ignores a revoked grant while honouring a second live one", () => {
    const rows = [
      { role: "admin" as const, revokedAt: new Date(NOW.getTime() - 1) },
      { role: "reviewer" as const, revokedAt: null },
    ];
    expect(evaluateOperator(rows, "reviewer", NOW)).toEqual({ ok: true });
    expect(evaluateOperator(rows, "admin", NOW)).toEqual({
      ok: false,
      reason: "insufficient_role",
    });
  });
});
