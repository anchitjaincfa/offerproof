import { sql } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { rateLimitBuckets } from "@/db/schema";
import { ipPrefix, normalizeEmail, pepperedDigest, rateLimitPepper } from "@/lib/auth/crypto";
import {
  combine,
  decide,
  windowExpiryFor,
  windowStartFor,
  type WindowDecision,
  type WindowPolicy,
} from "./window";

export * from "./window";

/**
 * DB-backed fixed-window rate limiting.
 *
 * Postgres rather than Redis because this codebase already has exactly one
 * stateful dependency, and adding a second one to protect a login form is a bad
 * trade. Fixed window rather than sliding log because the accuracy difference
 * does not matter at "5 login emails per 15 minutes" and the fixed window is a
 * single upsert with no scan.
 */

export const LOGIN_LINK_IP_POLICY: WindowPolicy = {
  namespace: "auth:request-link:ip",
  limit: 20,
  windowMs: 15 * 60 * 1000,
};

export const LOGIN_LINK_EMAIL_POLICY: WindowPolicy = {
  namespace: "auth:request-link:email",
  limit: 5,
  windowMs: 15 * 60 * 1000,
};

function bucketKey(namespace: string, rawKey: string): string {
  // The namespace is folded into the digest as well as the column, so the same
  // email cannot be correlated across namespaces by comparing digests.
  return pepperedDigest(`${namespace} ${rawKey}`, rateLimitPepper());
}

/**
 * Increment one bucket and decide.
 *
 * ON CONFLICT DO UPDATE ... RETURNING is the whole concurrency story: the read,
 * the increment, and the write are one statement, so two simultaneous requests
 * see 1 and 2, never 1 and 1.
 */
export async function consume(
  policy: WindowPolicy,
  rawKey: string,
  options: { now?: Date; db?: Db } = {},
): Promise<WindowDecision> {
  const now = options.now ?? new Date();
  const db = options.db ?? getDb();
  const windowStart = windowStartFor(now, policy.windowMs);
  const expiresAt = windowExpiryFor(windowStart, policy.windowMs);
  const keyDigest = bucketKey(policy.namespace, rawKey);

  const rows = await db
    .insert(rateLimitBuckets)
    .values({
      namespace: policy.namespace,
      keyDigest,
      windowStart,
      count: 1,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: [
        rateLimitBuckets.namespace,
        rateLimitBuckets.keyDigest,
        rateLimitBuckets.windowStart,
      ],
      set: { count: sql`${rateLimitBuckets.count} + 1` },
    })
    .returning({ count: rateLimitBuckets.count });

  const count = rows[0]?.count ?? 1;
  return decide(count, policy, now);
}

/**
 * The login-link limiter: IP prefix AND normalized email, both required.
 *
 * BOTH buckets are consumed before either is inspected. Short-circuiting on the
 * IP bucket would make response time depend on which check failed, and the
 * whole point of the enumeration-safe login endpoint is that its timing carries
 * no information. One attacker rotating addresses against a single mailbox is
 * stopped by the email bucket; one address spraying many mailboxes is stopped
 * by the IP bucket. Either check alone leaves the other attack wide open.
 */
export async function consumeLoginLink(input: {
  readonly ip: string | null | undefined;
  readonly email: string;
  readonly now?: Date;
  readonly db?: Db;
}): Promise<WindowDecision> {
  const now = input.now ?? new Date();
  const db = input.db;
  const [byIp, byEmail] = await Promise.all([
    consume(LOGIN_LINK_IP_POLICY, ipPrefix(input.ip), { now, db }),
    consume(LOGIN_LINK_EMAIL_POLICY, normalizeEmail(input.email), { now, db }),
  ]);
  return combine([byIp, byEmail]);
}

/** Headers a caller can attach without leaking which bucket tripped. */
export function rateLimitHeaders(decision: WindowDecision): Record<string, string> {
  const resetIn = Math.max(0, Math.ceil((decision.resetAt.getTime() - Date.now()) / 1000));
  const headers: Record<string, string> = {
    "RateLimit-Limit": String(decision.limit),
    "RateLimit-Remaining": String(decision.remaining),
    "RateLimit-Reset": String(resetIn),
  };
  if (!decision.allowed) headers["Retry-After"] = String(decision.retryAfterSeconds);
  return headers;
}

/** Housekeeping for the cron tick. An expired bucket carries no meaning. */
export async function purgeExpiredBuckets(options: { now?: Date; db?: Db } = {}): Promise<number> {
  const now = options.now ?? new Date();
  const db = options.db ?? getDb();
  const deleted = await db
    .delete(rateLimitBuckets)
    .where(sql`${rateLimitBuckets.expiresAt} < ${now}`)
    .returning({ namespace: rateLimitBuckets.namespace });
  return deleted.length;
}
