import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb, withTransaction, type Db } from "@/db/client";
import { magicLinkTokens, users } from "@/db/schema";
import {
  ipPrefix,
  magicLinkPepper,
  newOpaqueToken,
  normalizeEmail,
  pepperedDigest,
} from "./crypto";
import {
  MAGIC_LINK_TTL_MS,
  evaluateMagicLink,
  magicLinkExpiryFrom,
  type MagicLinkPurpose,
  type MagicLinkRejection,
} from "./policy";
import { safeRedirectPath } from "./origin";
import { issueSession, revokeSession, type IssuedSession } from "./session";

/**
 * Magic-link issuance and consumption.
 *
 * The token is 32 bytes of CSPRNG. The database stores only
 * HMAC-SHA256(MAGIC_LINK_PEPPER, token), so a leaked table is a list of
 * digests, not a list of working login links.
 */

export function magicLinkDigest(token: string): string {
  return pepperedDigest(token, magicLinkPepper());
}

export interface IssuedMagicLink {
  /** Row id. Safe to log and to use as an outbox dedupe key; the token is not. */
  readonly tokenId: string;
  readonly token: string;
  readonly emailNormalized: string;
  readonly expiresAt: Date;
  readonly redirectPath: string;
}

/**
 * Create a link.
 *
 * Note what this does NOT do: it does not tell the caller whether the address
 * belongs to an existing user. `user_id` is filled in when we happen to know
 * it, and left null otherwise; either way the link is issued and the response
 * is identical. Enumeration resistance is a property of the whole path, and it
 * starts here.
 */
export async function issueMagicLink(input: {
  readonly email: string;
  readonly purpose?: MagicLinkPurpose;
  readonly redirectPath?: string | null;
  readonly ip?: string | null;
  readonly now?: Date;
  readonly db?: Db;
}): Promise<IssuedMagicLink> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();
  const emailNormalized = normalizeEmail(input.email);
  const token = newOpaqueToken();
  const redirectPath = safeRedirectPath(input.redirectPath);

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.emailNormalized, emailNormalized))
    .limit(1);

  const expiresAt = magicLinkExpiryFrom(now, MAGIC_LINK_TTL_MS);

  const [inserted] = await db
    .insert(magicLinkTokens)
    .values({
      emailNormalized,
      userId: existing?.id ?? null,
      tokenDigest: magicLinkDigest(token),
      purpose: input.purpose ?? "login",
      redirectPath,
      requestedAt: now,
      expiresAt,
      // The prefix, digested. The buckets and this column must never hold a
      // plaintext address list.
      requestIpDigest: pepperedDigest(ipPrefix(input.ip), magicLinkPepper()),
    })
    .returning({ id: magicLinkTokens.id });

  if (!inserted) throw new Error("failed to issue magic link");
  return { tokenId: inserted.id, token, emailNormalized, expiresAt, redirectPath };
}

/**
 * The atomic consumption predicate, named so a test can assert it is intact.
 *
 * All four conditions are inside ONE `UPDATE ... RETURNING`. Splitting them —
 * SELECT, decide, UPDATE — reintroduces the replay race this exists to close:
 * two requests carrying the same token both read `consumed_at IS NULL`, both
 * conclude the link is fresh, and both mint a session.
 */
export const MAGIC_LINK_CONSUME_CONDITIONS = [
  "token_digest = $digest",
  "purpose = $purpose",
  "consumed_at IS NULL",
  "expires_at > $now",
] as const;

export interface ConsumedLogin {
  readonly userId: string;
  readonly emailNormalized: string;
  readonly redirectPath: string;
  readonly session: IssuedSession;
  readonly createdUser: boolean;
}

export type ConsumeResult =
  | { readonly ok: true; readonly login: ConsumedLogin }
  | { readonly ok: false; readonly reason: MagicLinkRejection };

/**
 * Consume a link and issue a session.
 *
 * ONE TRANSACTION covers all three writes: token consumption, user creation,
 * and session issuance. Any split leaves a real failure mode —
 *
 *   - consume, then crash before creating the user: the person's only link is
 *     burned and they cannot log in at all;
 *   - create the user, then fail to consume: an account exists that nothing
 *     points at, and the link is still replayable;
 *   - consume and create, then fail to issue: a burned link and a login that
 *     silently did nothing.
 *
 * The transaction performs no network I/O, so it is short by construction.
 */
export async function consumeMagicLink(input: {
  readonly token: string;
  readonly purpose?: MagicLinkPurpose;
  readonly previousSessionId?: string | null;
  readonly now?: Date;
}): Promise<ConsumeResult> {
  const now = input.now ?? new Date();
  const purpose = input.purpose ?? "login";
  const digest = magicLinkDigest(input.token);

  return withTransaction(async (tx) => {
    // (1) Atomic single-use claim. The row is only returned if it was still
    // unconsumed and unexpired at the instant of the UPDATE.
    const claimed = await tx
      .update(magicLinkTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(magicLinkTokens.tokenDigest, digest),
          eq(magicLinkTokens.purpose, purpose),
          isNull(magicLinkTokens.consumedAt),
          sql`${magicLinkTokens.expiresAt} > ${now}`,
        ),
      )
      .returning({
        id: magicLinkTokens.id,
        emailNormalized: magicLinkTokens.emailNormalized,
        userId: magicLinkTokens.userId,
        redirectPath: magicLinkTokens.redirectPath,
      });

    const row = claimed[0];
    if (!row) {
      // Classify for the audit log only. This read decides nothing; the UPDATE
      // above already decided, and it decided no.
      const [diagnostic] = await tx
        .select({
          id: magicLinkTokens.id,
          emailNormalized: magicLinkTokens.emailNormalized,
          userId: magicLinkTokens.userId,
          purpose: magicLinkTokens.purpose,
          redirectPath: magicLinkTokens.redirectPath,
          expiresAt: magicLinkTokens.expiresAt,
          consumedAt: magicLinkTokens.consumedAt,
        })
        .from(magicLinkTokens)
        .where(eq(magicLinkTokens.tokenDigest, digest))
        .limit(1);
      const verdict = evaluateMagicLink(diagnostic ?? null, { purpose, now });
      return { ok: false, reason: verdict.ok ? "not_found" : verdict.reason };
    }

    // (2) Create-on-first-login. ON CONFLICT DO UPDATE rather than DO NOTHING
    // so the row is returned either way: two links for a brand-new address,
    // clicked together, must converge on one user rather than one of them
    // finding nothing to return.
    const [user] = await tx
      .insert(users)
      .values({ emailNormalized: row.emailNormalized, status: "active", createdAt: now })
      .onConflictDoUpdate({
        target: users.emailNormalized,
        set: { emailNormalized: sql`excluded.email_normalized` },
      })
      .returning({ id: users.id, createdAt: users.createdAt });

    if (!user) throw new Error("failed to resolve user during login");
    const createdUser = user.createdAt.getTime() === now.getTime();

    // Backfill the link's user_id so the audit trail is complete.
    if (!row.userId) {
      await tx
        .update(magicLinkTokens)
        .set({ userId: user.id })
        .where(eq(magicLinkTokens.id, row.id));
    }

    // (3) Rotate. Any session the browser was already carrying dies here, in
    // this same transaction — that is what makes session fixation unprofitable.
    const session = await issueSession(tx, {
      userId: user.id,
      now,
      rotatedFromSessionId: input.previousSessionId ?? null,
    });
    if (input.previousSessionId) {
      await revokeSession(tx, input.previousSessionId, now);
    }

    return {
      ok: true,
      login: {
        userId: user.id,
        emailNormalized: row.emailNormalized,
        redirectPath: safeRedirectPath(row.redirectPath),
        session,
        createdUser,
      },
    };
  });
}
