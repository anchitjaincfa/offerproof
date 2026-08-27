import { constantTimeEquals } from "./crypto";

/**
 * The pure decision core of authentication.
 *
 * Every rule that decides "is this request allowed" lives here as a function of
 * plain data, so it can be exhaustively unit-tested without a database. The SQL
 * in session.ts and magic-link.ts enforces the SAME rules atomically; the
 * constants below are the single written description of them, and the tests
 * assert that the SQL still mentions every condition.
 */

/* -------------------------------------------------------------------------- */
/* Magic links                                                                 */
/* -------------------------------------------------------------------------- */

export const MAGIC_LINK_TTL_MS = 15 * 60 * 1000;

export type MagicLinkPurpose = "login" | "operator_login" | "email_change";

export interface MagicLinkRow {
  readonly id: string;
  readonly emailNormalized: string;
  readonly userId: string | null;
  readonly purpose: MagicLinkPurpose;
  readonly redirectPath: string | null;
  readonly expiresAt: Date;
  readonly consumedAt: Date | null;
}

export type MagicLinkRejection =
  | "not_found"
  | "already_consumed"
  | "expired"
  | "purpose_mismatch";

export type Decision<T extends string> = { readonly ok: true } | { readonly ok: false; readonly reason: T };

/**
 * The consumption predicate, in TypeScript.
 *
 * THIS IS A MIRROR, NOT THE ENFORCEMENT. Checking these conditions in
 * application code and then issuing a separate UPDATE is a textbook TOCTOU: two
 * requests carrying the same link both read `consumed_at IS NULL`, both decide
 * yes, and both get a session. The authority is the single atomic
 * `UPDATE ... WHERE ... RETURNING` in magic-link.ts. This function exists to
 * explain the rule, to classify a null result for logging, and to be tested.
 *
 * All four conditions are load-bearing:
 *   - digest match      : proves possession of the token (checked by the WHERE)
 *   - purpose match     : an email-change link must not mint a login session
 *   - consumed_at IS NULL : single use
 *   - expires_at > now  : 15-minute TTL
 */
export function evaluateMagicLink(
  row: MagicLinkRow | null,
  input: { readonly purpose: MagicLinkPurpose; readonly now: Date },
): Decision<MagicLinkRejection> {
  if (!row) return { ok: false, reason: "not_found" };
  if (row.consumedAt !== null) return { ok: false, reason: "already_consumed" };
  if (row.purpose !== input.purpose) return { ok: false, reason: "purpose_mismatch" };
  if (row.expiresAt.getTime() <= input.now.getTime()) return { ok: false, reason: "expired" };
  return { ok: true };
}

export function magicLinkExpiryFrom(now: Date, ttlMs: number = MAGIC_LINK_TTL_MS): Date {
  return new Date(now.getTime() + ttlMs);
}

/* -------------------------------------------------------------------------- */
/* Sessions                                                                    */
/* -------------------------------------------------------------------------- */

/** Sliding. Refreshed on activity. */
export const SESSION_IDLE_TTL_MS = 12 * 60 * 60 * 1000;
/** Hard ceiling. No amount of activity extends it. */
export const SESSION_ABSOLUTE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export interface SessionRow {
  readonly id: string;
  readonly userId: string;
  readonly csrfDigest: string;
  readonly idleExpiresAt: Date;
  readonly absoluteExpiresAt: Date;
  readonly revokedAt: Date | null;
}

export type SessionRejection =
  | "not_found"
  | "revoked"
  | "idle_expired"
  | "absolute_expired"
  | "user_inactive";

/**
 * BOTH expiries are enforced, and both server-side.
 *
 * A cookie's Max-Age is a request from the server that the browser politely
 * honours; it is not a control. An attacker who has the cookie value simply
 * replays it. Idle expiry limits the window in which a stolen cookie is useful;
 * absolute expiry guarantees that window ends regardless of how busy the
 * attacker keeps the session.
 */
export function evaluateSession(
  row: SessionRow | null,
  input: { readonly now: Date; readonly userStatus?: string | null },
): Decision<SessionRejection> {
  if (!row) return { ok: false, reason: "not_found" };
  if (row.revokedAt !== null) return { ok: false, reason: "revoked" };
  const now = input.now.getTime();
  if (row.absoluteExpiresAt.getTime() <= now) return { ok: false, reason: "absolute_expired" };
  if (row.idleExpiresAt.getTime() <= now) return { ok: false, reason: "idle_expired" };
  if (input.userStatus !== undefined && input.userStatus !== "active") {
    return { ok: false, reason: "user_inactive" };
  }
  return { ok: true };
}

/**
 * The refreshed idle deadline, clamped to the absolute deadline.
 *
 * Without the clamp, a session that is used every hour never dies, and the
 * absolute ceiling becomes decorative.
 */
export function nextIdleExpiry(
  now: Date,
  absoluteExpiresAt: Date,
  idleTtlMs: number = SESSION_IDLE_TTL_MS,
): Date {
  const slid = now.getTime() + idleTtlMs;
  return new Date(Math.min(slid, absoluteExpiresAt.getTime()));
}

/* -------------------------------------------------------------------------- */
/* CSRF                                                                        */
/* -------------------------------------------------------------------------- */

export const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export type CsrfRejection =
  | "missing_session"
  | "missing_token"
  | "token_mismatch"
  | "missing_origin"
  | "origin_mismatch"
  | "cross_site";

export interface CsrfInput {
  readonly method: string;
  readonly expectedOrigin: string;
  readonly originHeader: string | null;
  readonly secFetchSite: string | null;
  /** Digest of the token the client presented, or null when it presented none. */
  readonly presentedCsrfDigest: string | null;
  readonly sessionCsrfDigest: string | null;
}

/**
 * Defence in depth, three independent layers, ALL required for a mutation.
 *
 *   1. Synchronizer token — the only layer that survives a browser that sends
 *      no Origin header and a `SameSite` bypass. It is per-session and stored
 *      as a digest, so reading the sessions table does not yield a usable one.
 *   2. Origin header — cheap, and catches the classic form-post from an
 *      attacker page. A MISSING Origin on a state-changing request is treated
 *      as a failure, not a pass: every browser that can make a cross-origin
 *      POST also sends it.
 *   3. Sec-Fetch-Site — newest and strongest, and absent on older browsers, so
 *      it is checked only when present.
 *
 * Any one of these alone has a known bypass. Requiring all three does not.
 */
export function evaluateCsrf(input: CsrfInput): Decision<CsrfRejection> {
  if (SAFE_METHODS.has(input.method.toUpperCase())) return { ok: true };

  if (!input.sessionCsrfDigest) return { ok: false, reason: "missing_session" };

  if (!input.originHeader) return { ok: false, reason: "missing_origin" };
  if (input.originHeader !== input.expectedOrigin) return { ok: false, reason: "origin_mismatch" };

  // Absent on older browsers; when present it is authoritative.
  if (input.secFetchSite !== null && input.secFetchSite !== "same-origin") {
    return { ok: false, reason: "cross_site" };
  }

  if (!input.presentedCsrfDigest) return { ok: false, reason: "missing_token" };
  if (!constantTimeEquals(input.presentedCsrfDigest, input.sessionCsrfDigest)) {
    return { ok: false, reason: "token_mismatch" };
  }

  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/* Operator authority                                                          */
/* -------------------------------------------------------------------------- */

export type OperatorRole = "reviewer" | "admin";

export interface OperatorGrantRow {
  readonly role: OperatorRole;
  readonly revokedAt: Date | null;
}

export type OperatorRejection = "no_grant" | "revoked" | "insufficient_role";

/** An admin can do anything a reviewer can. The reverse is not true. */
const ROLE_IMPLIES: Readonly<Record<OperatorRole, readonly OperatorRole[]>> = {
  admin: ["admin", "reviewer"],
  reviewer: ["reviewer"],
};

/**
 * Decide operator authority from grant rows that were read LIVE.
 *
 * The caller must have just queried `operator_grants`. The role is never copied
 * onto the session: a session that carried "admin" would keep carrying it after
 * the grant was pulled, and the revocation would not take effect until the
 * person's next login — which is exactly when you least want to wait.
 */
export function evaluateOperator(
  rows: readonly OperatorGrantRow[],
  required: OperatorRole,
  now: Date,
): Decision<OperatorRejection> {
  if (rows.length === 0) return { ok: false, reason: "no_grant" };
  const live = rows.filter((r) => r.revokedAt === null || r.revokedAt.getTime() > now.getTime());
  if (live.length === 0) return { ok: false, reason: "revoked" };
  const satisfied = live.some((r) => ROLE_IMPLIES[r.role].includes(required));
  return satisfied ? { ok: true } : { ok: false, reason: "insufficient_role" };
}
