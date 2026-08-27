import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MAGIC_LINK_TTL_MS, evaluateMagicLink, type MagicLinkRow } from "./policy";

/**
 * Concurrency behaviour, without a database.
 *
 * The production authority is `UPDATE ... WHERE ... RETURNING` in
 * magic-link.ts and session.ts. What we model here is the SEMANTICS of that
 * statement — a claim that succeeds for at most one caller, because the state
 * test and the state change are one indivisible act.
 *
 * Modelling it is worthwhile because it is the difference between a correct
 * implementation and a plausible one: the tempting SELECT-then-decide-then-
 * UPDATE shape passes every single-request test ever written and hands out two
 * sessions for one link the first time two clicks land together.
 *
 * The second half of the file guards against drift: if someone rewrites the
 * real query and drops a condition, the source assertions fail here.
 */

/* -------------------------------------------------------------------------- */
/* A model of the atomic claim                                                 */
/* -------------------------------------------------------------------------- */

interface StoredToken extends MagicLinkRow {
  readonly digest: string;
}

class TokenStore {
  private rows = new Map<string, StoredToken>();

  insert(row: StoredToken): void {
    this.rows.set(row.digest, row);
  }

  peek(digest: string): StoredToken | null {
    return this.rows.get(digest) ?? null;
  }

  /**
   * The model of `UPDATE ... SET consumed_at = $now WHERE token_digest = $d AND
   * purpose = $p AND consumed_at IS NULL AND expires_at > $now RETURNING *`.
   *
   * Test and mutation are one step, exactly as Postgres executes them under the
   * row lock the UPDATE takes.
   */
  claim(digest: string, purpose: MagicLinkRow["purpose"], now: Date): StoredToken | null {
    const row = this.rows.get(digest);
    if (!row) return null;
    if (row.purpose !== purpose) return null;
    if (row.consumedAt !== null) return null;
    if (row.expiresAt.getTime() <= now.getTime()) return null;
    const claimed = { ...row, consumedAt: now };
    this.rows.set(digest, claimed);
    return claimed;
  }

  /** The WRONG shape, kept only so the test can demonstrate what it costs. */
  claimNonAtomically(
    digest: string,
    purpose: MagicLinkRow["purpose"],
    now: Date,
    interleave: () => void,
  ): StoredToken | null {
    const row = this.rows.get(digest);
    const verdict = evaluateMagicLink(row ?? null, { purpose, now });
    interleave(); // another request runs here
    if (!verdict.ok || !row) return null;
    const claimed = { ...this.rows.get(digest)!, consumedAt: now };
    this.rows.set(digest, claimed);
    return claimed;
  }
}

const NOW = new Date("2026-08-27T12:00:00Z");

function seed(store: TokenStore, overrides: Partial<StoredToken> = {}): string {
  const digest = "digest-abc";
  store.insert({
    digest,
    id: "link-1",
    emailNormalized: "ada@example.com",
    userId: null,
    purpose: "login",
    redirectPath: "/",
    expiresAt: new Date(NOW.getTime() + MAGIC_LINK_TTL_MS),
    consumedAt: null,
    ...overrides,
  });
  return digest;
}

describe("magic-link consumption is single-use", () => {
  it("REPLAY: the second use of the same token returns nothing", () => {
    const store = new TokenStore();
    const digest = seed(store);

    expect(store.claim(digest, "login", NOW)).not.toBeNull();
    expect(store.claim(digest, "login", new Date(NOW.getTime() + 1000))).toBeNull();
  });

  it("EXPIRY: a token past its 15-minute TTL is refused", () => {
    const store = new TokenStore();
    const digest = seed(store);
    const late = new Date(NOW.getTime() + MAGIC_LINK_TTL_MS + 1);
    expect(store.claim(digest, "login", late)).toBeNull();
    // The refusal came from the clock, not from the row: a rejected attempt
    // must not burn the link, or a slow clock would lock a user out for good.
    expect(store.peek(digest)?.consumedAt).toBeNull();
    expect(store.claim(digest, "login", NOW)).not.toBeNull();
  });

  it("SIMULTANEOUS CONSUMPTION: exactly one of two racing claims wins", () => {
    const store = new TokenStore();
    const digest = seed(store);

    const results = [store.claim(digest, "login", NOW), store.claim(digest, "login", NOW)];
    const winners = results.filter((r) => r !== null);
    expect(winners).toHaveLength(1);
  });

  it("SIMULTANEOUS CONSUMPTION: ten racing claims still yield exactly one session", () => {
    const store = new TokenStore();
    const digest = seed(store);
    const results = Array.from({ length: 10 }, () => store.claim(digest, "login", NOW));
    expect(results.filter((r) => r !== null)).toHaveLength(1);
  });

  it("shows why the SELECT-then-UPDATE shape is wrong", () => {
    const store = new TokenStore();
    const digest = seed(store);

    // Request A checks, request B slips in and completes, then A writes anyway.
    let second: StoredToken | null = null;
    const first = store.claimNonAtomically(digest, "login", NOW, () => {
      second = store.claimNonAtomically(digest, "login", NOW, () => {});
    });

    // Both callers believe they consumed the link. This is the bug the real
    // implementation avoids by never separating the check from the write.
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* Rotation                                                                    */
/* -------------------------------------------------------------------------- */

interface ModelSession {
  readonly id: string;
  readonly userId: string;
  revokedAt: Date | null;
  readonly rotatedFromSessionId: string | null;
}

class SessionStore {
  private rows = new Map<string, ModelSession>();
  private next = 0;

  /** Model of rotateSession(): issue then revoke, both inside one transaction. */
  rotate(userId: string, previousSessionId: string | null, now: Date): ModelSession {
    this.next += 1;
    const issued: ModelSession = {
      id: `sess-${this.next}`,
      userId,
      revokedAt: null,
      rotatedFromSessionId: previousSessionId,
    };
    this.rows.set(issued.id, issued);
    if (previousSessionId) {
      const prev = this.rows.get(previousSessionId);
      if (prev && prev.revokedAt === null) prev.revokedAt = now;
    }
    return issued;
  }

  /** Model of resolveSession(): a revoked row matches nothing. */
  resolve(sessionId: string): ModelSession | null {
    const row = this.rows.get(sessionId);
    if (!row || row.revokedAt !== null) return null;
    return row;
  }
}

describe("session rotation", () => {
  it("ROTATION INVALIDATES THE OLD SESSION", () => {
    const store = new SessionStore();
    const first = store.rotate("user-1", null, NOW);
    expect(store.resolve(first.id)).not.toBeNull();

    const second = store.rotate("user-1", first.id, new Date(NOW.getTime() + 1000));

    expect(second.id).not.toBe(first.id);
    expect(store.resolve(second.id)).not.toBeNull();
    // The value the browser held a moment ago is now worthless. This is what
    // makes a planted pre-login session useless to an attacker.
    expect(store.resolve(first.id)).toBeNull();
  });

  it("records the chain, so a rotation can be traced in an incident", () => {
    const store = new SessionStore();
    const first = store.rotate("user-1", null, NOW);
    const second = store.rotate("user-1", first.id, NOW);
    const third = store.rotate("user-1", second.id, NOW);
    expect(third.rotatedFromSessionId).toBe(second.id);
    expect(second.rotatedFromSessionId).toBe(first.id);
  });

  it("re-revoking an already revoked session is a no-op, not an error", () => {
    const store = new SessionStore();
    const first = store.rotate("user-1", null, NOW);
    store.rotate("user-1", first.id, NOW);
    expect(() => store.rotate("user-1", first.id, NOW)).not.toThrow();
    expect(store.resolve(first.id)).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* Drift guards on the real statements                                         */
/* -------------------------------------------------------------------------- */

function source(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

describe("the real consumption query keeps every condition", () => {
  const magicLink = source("./magic-link.ts");

  it("claims with a single UPDATE ... RETURNING, not a SELECT then UPDATE", () => {
    expect(magicLink).toContain(".update(magicLinkTokens)");
    expect(magicLink).toContain(".returning({");
  });

  it("tests digest, purpose, unconsumed, and unexpired in that same statement", () => {
    expect(magicLink).toContain("eq(magicLinkTokens.tokenDigest, digest)");
    expect(magicLink).toContain("eq(magicLinkTokens.purpose, purpose)");
    expect(magicLink).toContain("isNull(magicLinkTokens.consumedAt)");
    expect(magicLink).toContain("expiresAt} > ${now}");
  });

  it("does the whole login inside one transaction", () => {
    expect(magicLink).toContain("withTransaction");
    expect(magicLink).toContain("issueSession(tx");
  });
});

describe("the real session query keeps both expiries", () => {
  const session = source("./session.ts");

  it("validates and slides in one UPDATE", () => {
    expect(session).toContain(".update(sessions)");
    expect(session).toContain("isNull(sessions.revokedAt)");
    expect(session).toContain("idleExpiresAt} > ${now}");
    expect(session).toContain("absoluteExpiresAt} > ${now}");
  });

  it("clamps the slid deadline to the absolute ceiling in SQL", () => {
    expect(session).toContain("LEAST(");
  });
});
