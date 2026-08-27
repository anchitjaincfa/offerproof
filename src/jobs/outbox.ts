import { and, eq, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { toJsonColumn } from "@/db/json";
import { outboxMessages } from "@/db/schema";
import { redactValue } from "@/lib/redact";
import { DEFAULT_LEASE_MS, leaseDeadline } from "./fence";
import { newLeaseToken } from "./idempotency";
import { planAfterFailure, type BackoffOptions } from "./retry";

/**
 * The transactional outbox.
 *
 * EVERY externally visible side effect goes through here: emails, billing
 * events, brief delivery, webhooks. None of them ever happens inside a
 * retryable step.
 *
 * The reason is the at-least-once guarantee. A step can be executed twice — the
 * worker completed its work and died before recording it, so a replacement ran
 * it again. If that step called Resend directly, the customer gets two emails,
 * and there is no mechanism by which the second worker could have known.
 *
 * Writing an INTENT row instead makes the effect atomic with the state change
 * that justified it: both are in one transaction, so either both happened or
 * neither did. `dedupe_key` then collapses the duplicate intents into one row,
 * and a separate sender turns that one row into exactly one delivery.
 *
 * This is also why the sender is a different loop with its own lease: sending
 * is slow and external, and holding a database transaction across a vendor's
 * HTTP timeout would turn their bad afternoon into our outage.
 */

export type OutboxKind = typeof outboxMessages.$inferInsert.kind;

export interface EnqueueInput {
  readonly kind: OutboxKind;
  readonly dedupeKey: string;
  readonly payload: unknown;
  readonly engagementId?: string | null;
  readonly availableAt?: Date;
  readonly now?: Date;
  /** Pass the step's transaction so the intent and the state change commit together. */
  readonly db?: Db;
}

/**
 * Enqueue an intent. Safe to call twice.
 *
 * `ON CONFLICT (dedupe_key) DO NOTHING` is the exactly-once mechanism, and it
 * is enforced by a unique index rather than by a prior SELECT — two concurrent
 * retries both checking "does this key exist" would both see no and both
 * insert.
 *
 * Returns true when THIS call created the row, so a caller can tell a genuine
 * enqueue from a de-duplicated retry when writing its audit trail.
 */
export async function enqueue(input: EnqueueInput): Promise<boolean> {
  const db = input.db ?? getDb();
  const now = input.now ?? new Date();

  const rows = await db
    .insert(outboxMessages)
    .values({
      kind: input.kind,
      dedupeKey: input.dedupeKey,
      // Wire-encoded: a payload carrying Money would otherwise throw inside
      // JSON.stringify and lose the effect along with the transaction.
      payloadJson: toJsonColumn(input.payload) as Record<string, unknown>,
      engagementId: input.engagementId ?? null,
      state: "pending",
      availableAt: input.availableAt ?? now,
      createdAt: now,
    })
    .onConflictDoNothing({ target: outboxMessages.dedupeKey })
    .returning({ id: outboxMessages.id });

  return rows.length > 0;
}

export interface ClaimedMessage {
  readonly id: string;
  readonly kind: OutboxKind;
  readonly dedupeKey: string;
  readonly payload: unknown;
  readonly engagementId: string | null;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly leaseToken: string;
}

/**
 * Claim pending messages with the same SKIP LOCKED pattern as steps.
 *
 * Claimed in `sending` state with a lease, so a sender that dies mid-flight
 * releases the message rather than stranding it.
 */
export async function claimMessages(input: {
  readonly limit?: number;
  readonly now?: Date;
  readonly leaseMs?: number;
  readonly db?: Db;
}): Promise<ClaimedMessage[]> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();
  const limit = Math.max(1, input.limit ?? 10);
  const until = leaseDeadline(now, input.leaseMs ?? DEFAULT_LEASE_MS);
  const token = newLeaseToken();

  const rows = await db.execute<{
    id: string;
    kind: OutboxKind;
    dedupe_key: string;
    payload_json: unknown;
    engagement_id: string | null;
    attempts: number;
    max_attempts: number;
  }>(sql`
    UPDATE "offerproof"."outbox_messages" AS m
       SET state       = 'sending',
           lease_token = ${token},
           lease_until = ${until},
           attempts    = m.attempts + 1
     WHERE m.id IN (
       SELECT c.id
         FROM "offerproof"."outbox_messages" AS c
        WHERE c.state = 'pending'
          AND c.available_at <= clock_timestamp()
        ORDER BY c.available_at ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}
     )
    RETURNING m.id, m.kind, m.dedupe_key, m.payload_json, m.engagement_id,
              m.attempts, m.max_attempts
  `);

  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    dedupeKey: r.dedupe_key,
    payload: r.payload_json,
    engagementId: r.engagement_id,
    attempts: r.attempts,
    maxAttempts: r.max_attempts,
    leaseToken: token,
  }));
}

/** The same three-condition fence the steps use. */
function messageFence(id: string, leaseToken: string, now: Date) {
  return and(
    eq(outboxMessages.id, id),
    eq(outboxMessages.state, "sending"),
    eq(outboxMessages.leaseToken, leaseToken),
    // clock_timestamp(), NOT CURRENT_TIMESTAMP.
    //
    // CURRENT_TIMESTAMP is TRANSACTION-START time in Postgres. A transaction that
    // opens just before a lease expires and then blocks — on a lock, on a slow
    // statement — still reads the old instant and passes the fence after the
    // lease has actually lapsed. clock_timestamp() reads the wall clock at
    // statement execution, which is the only reading that closes that window.
    sql`${outboxMessages.leaseUntil} > clock_timestamp()`,
  );
}

/**
 * Mark a message sent, fenced.
 *
 * A false return means a slow sender lost its lease and a replacement may have
 * already delivered the message. There is nothing to do about it here: the
 * delivery already happened, and the honest record is the one written by the
 * sender that still held the lease.
 */
export async function markSent(input: {
  readonly id: string;
  readonly leaseToken: string;
  readonly now?: Date;
  readonly db?: Db;
  /**
   * Overwrite the payload once the message is delivered.
   *
   * Set for anything whose payload is itself a credential — the login email
   * carries a live magic link, and a delivered row has no further use for it.
   * The row survives for the audit trail; the secret does not.
   */
  readonly clearPayload?: boolean;
}): Promise<boolean> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();
  const rows = await db
    .update(outboxMessages)
    .set({
      state: "sent",
      sentAt: now,
      leaseToken: null,
      leaseUntil: null,
      errorJson: null,
      ...(input.clearPayload ? { payloadJson: { redacted: true } } : {}),
    })
    .where(messageFence(input.id, input.leaseToken, now))
    .returning({ id: outboxMessages.id });
  return rows.length > 0;
}

/** Record a send failure and schedule a retry, or dead-letter it. Fenced. */
export async function markFailed(input: {
  readonly id: string;
  readonly leaseToken: string;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly error: unknown;
  readonly now?: Date;
  readonly backoff?: BackoffOptions;
  readonly db?: Db;
}): Promise<boolean> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();
  const plan = planAfterFailure({
    attempt: input.attempts,
    maxAttempts: input.maxAttempts,
    error: input.error,
    now,
    backoff: input.backoff,
  });

  // A permanently-failed delivery is dead: there is no state between "we will
  // try again" and "a human must look at this".
  const nextState = plan.state === "pending" ? "pending" : "dead";

  const rows = await db
    .update(outboxMessages)
    .set({
      state: nextState,
      availableAt: plan.availableAt,
      deadAt: nextState === "dead" ? now : null,
      errorJson: toJsonColumn(
        redactValue({
          code: plan.failure.code,
          class: plan.failure.class,
          message: plan.failure.message,
        }),
      ),
      leaseToken: null,
      leaseUntil: null,
    })
    .where(messageFence(input.id, input.leaseToken, now))
    .returning({ id: outboxMessages.id });

  return rows.length > 0;
}

/** Hygiene, like the step reaper. Correctness does not depend on it. */
export async function reapExpiredMessageLeases(
  input: { readonly now?: Date; readonly db?: Db } = {},
): Promise<number> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();
  const rows = await db
    .update(outboxMessages)
    .set({ state: "pending", leaseToken: null, leaseUntil: null, availableAt: now })
    .where(and(eq(outboxMessages.state, "sending"), sql`${outboxMessages.leaseUntil} <= clock_timestamp()`))
    .returning({ id: outboxMessages.id });
  return rows.length;
}
