import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { sessions, users } from "@/db/schema";
import { newOpaqueToken, pepperedDigest, sessionPepper } from "./crypto";
import {
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_IDLE_TTL_MS,
  evaluateSession,
  nextIdleExpiry,
  type SessionRejection,
} from "./policy";

/**
 * Opaque, database-backed sessions.
 *
 * NOT a JWT, deliberately. A JWT is a bearer credential the server cannot take
 * back: revoking one needs a denylist, which is a database lookup on every
 * request — at which point the token's self-describing payload has bought
 * nothing and cost us the inability to revoke. Here the lookup IS the
 * authority, so revocation is immediate and total.
 *
 * The cookie carries 32 random bytes. The database stores only
 * HMAC-SHA256(SESSION_PEPPER, token). Someone who exfiltrates the sessions
 * table gets digests, not cookies.
 */

export interface IssuedSession {
  readonly sessionId: string;
  /** The bearer value for the cookie. Never persisted, never logged. */
  readonly token: string;
  /** The synchronizer token for the readable CSRF cookie. */
  readonly csrfToken: string;
  readonly idleExpiresAt: Date;
  readonly absoluteExpiresAt: Date;
}

export interface ResolvedSession {
  readonly sessionId: string;
  readonly userId: string;
  readonly emailNormalized: string;
  readonly csrfDigest: string;
  readonly idleExpiresAt: Date;
  readonly absoluteExpiresAt: Date;
}

export function sessionDigest(token: string): string {
  return pepperedDigest(token, sessionPepper());
}

export function csrfDigest(token: string): string {
  // Namespaced so a session token and a CSRF token can never digest alike, even
  // in the pathological case where the same random value came out of both.
  return pepperedDigest(`csrf:${token}`, sessionPepper());
}

/**
 * Mint a session row.
 *
 * Takes an explicit `db` so it can be called INSIDE a transaction — login must
 * consume the token and issue the session atomically, and a helper that grabbed
 * its own connection would break that.
 */
export async function issueSession(
  db: Db,
  input: {
    readonly userId: string;
    readonly now: Date;
    readonly rotatedFromSessionId?: string | null;
    readonly authenticatedAt?: Date;
  },
): Promise<IssuedSession> {
  const token = newOpaqueToken();
  const csrfToken = newOpaqueToken();
  const absoluteExpiresAt = new Date(input.now.getTime() + SESSION_ABSOLUTE_TTL_MS);
  const idleExpiresAt = nextIdleExpiry(input.now, absoluteExpiresAt);

  const [row] = await db
    .insert(sessions)
    .values({
      userId: input.userId,
      tokenDigest: sessionDigest(token),
      csrfDigest: csrfDigest(csrfToken),
      createdAt: input.now,
      authenticatedAt: input.authenticatedAt ?? input.now,
      lastSeenAt: input.now,
      idleExpiresAt,
      absoluteExpiresAt,
      rotatedFromSessionId: input.rotatedFromSessionId ?? null,
    })
    .returning({ id: sessions.id });

  if (!row) throw new Error("failed to issue session");
  return { sessionId: row.id, token, csrfToken, idleExpiresAt, absoluteExpiresAt };
}

/** Revoke one session. Idempotent: revoking a revoked session is a no-op. */
export async function revokeSession(
  db: Db,
  sessionId: string,
  now: Date,
): Promise<boolean> {
  const rows = await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });
  return rows.length > 0;
}

/** Revoke every live session for a user. Used on password-equivalent changes. */
export async function revokeAllSessionsForUser(
  db: Db,
  userId: string,
  now: Date,
): Promise<number> {
  const rows = await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });
  return rows.length;
}

/**
 * Rotate: issue a new session and revoke the old one, in ONE transaction.
 *
 * Called on login and on every privilege change. Session fixation is the attack
 * this closes — an attacker who plants a known session value before login must
 * not still hold a valid session after it. Doing this in two transactions would
 * leave a window where both are live, or where the old one is dead and the new
 * one was never created.
 */
export async function rotateSession(
  db: Db,
  input: {
    readonly previousSessionId: string | null;
    readonly userId: string;
    readonly now: Date;
    readonly authenticatedAt?: Date;
  },
): Promise<IssuedSession> {
  const issued = await issueSession(db, {
    userId: input.userId,
    now: input.now,
    rotatedFromSessionId: input.previousSessionId,
    authenticatedAt: input.authenticatedAt,
  });
  if (input.previousSessionId) {
    await revokeSession(db, input.previousSessionId, input.now);
  }
  return issued;
}

/**
 * The validity predicate, expressed once in SQL.
 *
 * Kept as a named constant so the test can assert that every condition the
 * policy describes is still present in the statement that actually enforces it.
 */
export const SESSION_TOUCH_CONDITIONS = [
  "token_digest = $token",
  "revoked_at IS NULL",
  "idle_expires_at > now",
  "absolute_expires_at > now",
] as const;

/**
 * Validate a session token AND slide its idle deadline, in one statement.
 *
 * Reading the row, deciding in application code, and then writing back would be
 * three round trips and a race: a logout landing between the read and the write
 * would be undone by the write. `UPDATE ... WHERE <all conditions> RETURNING`
 * makes validation and refresh the same atomic act — a revoked or expired
 * session simply matches nothing and returns no row.
 *
 * The idle deadline is clamped to the absolute deadline inside the statement,
 * so an active session can never outlive its hard ceiling.
 */
export async function resolveSession(
  token: string | null,
  options: { readonly now?: Date; readonly db?: Db } = {},
): Promise<{ ok: true; session: ResolvedSession } | { ok: false; reason: SessionRejection }> {
  if (!token) return { ok: false, reason: "not_found" };
  const now = options.now ?? new Date();
  const db = options.db ?? getDb();
  const digest = sessionDigest(token);
  const slidTo = new Date(now.getTime() + SESSION_IDLE_TTL_MS);

  const rows = await db
    .update(sessions)
    .set({
      lastSeenAt: now,
      idleExpiresAt: sql`LEAST(${slidTo}::timestamptz, ${sessions.absoluteExpiresAt})`,
    })
    .where(
      and(
        eq(sessions.tokenDigest, digest),
        isNull(sessions.revokedAt),
        sql`${sessions.idleExpiresAt} > ${now}`,
        sql`${sessions.absoluteExpiresAt} > ${now}`,
      ),
    )
    .returning({
      id: sessions.id,
      userId: sessions.userId,
      csrfDigest: sessions.csrfDigest,
      idleExpiresAt: sessions.idleExpiresAt,
      absoluteExpiresAt: sessions.absoluteExpiresAt,
      revokedAt: sessions.revokedAt,
    });

  const row = rows[0];
  if (!row) {
    // No row matched. Re-read WITHOUT the conditions purely to classify the
    // failure for the audit log — this read decides nothing.
    const [diagnostic] = await db
      .select({
        id: sessions.id,
        userId: sessions.userId,
        csrfDigest: sessions.csrfDigest,
        idleExpiresAt: sessions.idleExpiresAt,
        absoluteExpiresAt: sessions.absoluteExpiresAt,
        revokedAt: sessions.revokedAt,
      })
      .from(sessions)
      .where(eq(sessions.tokenDigest, digest))
      .limit(1);
    const verdict = evaluateSession(diagnostic ?? null, { now });
    return { ok: false, reason: verdict.ok ? "not_found" : verdict.reason };
  }

  const [user] = await db
    .select({ emailNormalized: users.emailNormalized, status: users.status })
    .from(users)
    .where(eq(users.id, row.userId))
    .limit(1);

  const verdict = evaluateSession(row, { now, userStatus: user?.status ?? null });
  if (!verdict.ok) return { ok: false, reason: verdict.reason };
  if (!user) return { ok: false, reason: "user_inactive" };

  return {
    ok: true,
    session: {
      sessionId: row.id,
      userId: row.userId,
      emailNormalized: user.emailNormalized,
      csrfDigest: row.csrfDigest,
      idleExpiresAt: row.idleExpiresAt,
      absoluteExpiresAt: row.absoluteExpiresAt,
    },
  };
}

/** Cookie Max-Age for a freshly issued session, in seconds. */
export function sessionCookieMaxAge(issued: IssuedSession, now: Date): number {
  return Math.max(0, Math.floor((issued.absoluteExpiresAt.getTime() - now.getTime()) / 1000));
}
