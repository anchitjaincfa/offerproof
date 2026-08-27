import { and, eq, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { toJsonColumn } from "@/db/json";
import { researchSteps, stepEvents } from "@/db/schema";
import { redactValue } from "@/lib/redact";
import { DEFAULT_LEASE_MS, leaseDeadline } from "./fence";
import { newLeaseToken } from "./idempotency";
import type { StepState } from "./join";
import { planAfterFailure, type BackoffOptions } from "./retry";

/**
 * Claiming and completing steps.
 *
 * Two rules govern every statement in this file:
 *
 *   1. Claims use `FOR UPDATE SKIP LOCKED`, so N workers polling the same queue
 *      hand out N distinct rows instead of N-1 of them blocking on a lock.
 *   2. Completions are FENCED on all three conditions (see fence.ts).
 */

export interface ClaimedStep {
  readonly id: string;
  readonly jobId: string;
  readonly agentKey: string;
  readonly stepVersion: string;
  readonly inputHash: string;
  readonly inputJson: unknown;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly leaseToken: string;
  readonly leaseUntil: Date;
}

/**
 * Claim one ready step.
 *
 * The shape is `UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED LIMIT 1)`.
 * The inner SELECT takes a row lock and steps over rows other workers already
 * hold; the outer UPDATE stamps the lease. Both happen in one statement, so
 * there is no window in which a row is chosen but not yet claimed.
 *
 * `attempt` is incremented HERE, at claim time, not at failure time. A worker
 * that dies without reporting anything has still consumed an attempt, and
 * incrementing on failure would let a step that crashes the process hard retry
 * forever.
 */
export async function claimNextStep(input: {
  readonly workerId: string;
  readonly now?: Date;
  readonly leaseMs?: number;
  readonly db?: Db;
}): Promise<ClaimedStep | null> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();
  const leaseMs = input.leaseMs ?? DEFAULT_LEASE_MS;
  const until = leaseDeadline(now, leaseMs);
  const token = newLeaseToken();

  const rows = await db.execute<{
    id: string;
    job_id: string;
    agent_key: string;
    step_version: string;
    input_hash: string;
    input_json: unknown;
    attempt: number;
    max_attempts: number;
  }>(sql`
    UPDATE "offerproof"."research_steps" AS s
       SET state        = 'running',
           lease_token  = ${token},
           lease_until  = ${until},
           worker_id    = ${input.workerId},
           attempt      = s.attempt + 1,
           started_at   = COALESCE(s.started_at, ${now})
     WHERE s.id = (
       SELECT c.id
         FROM "offerproof"."research_steps" AS c
        WHERE c.state = 'ready'
          AND c.available_at <= clock_timestamp()
        ORDER BY c.available_at ASC
        FOR UPDATE SKIP LOCKED
        LIMIT 1
     )
    RETURNING s.id, s.job_id, s.agent_key, s.step_version, s.input_hash,
              s.input_json, s.attempt, s.max_attempts
  `);

  const row = rows[0];
  if (!row) return null;

  await appendStepEvent(db, {
    stepId: row.id,
    jobId: row.job_id,
    kind: "claimed",
    attempt: row.attempt,
    workerId: input.workerId,
    leaseToken: token,
    now,
  });

  return {
    id: row.id,
    jobId: row.job_id,
    agentKey: row.agent_key,
    stepVersion: row.step_version,
    inputHash: row.input_hash,
    inputJson: row.input_json,
    attempt: row.attempt,
    maxAttempts: row.max_attempts,
    leaseToken: token,
    leaseUntil: until,
  };
}

/**
 * THE FENCE, in the statement that actually enforces it.
 *
 * All three conditions. `lease_token = $token` alone is not enough — see the
 * long note at the top of fence.ts for the exact window it leaves open.
 */
function fenceWhere(stepId: string, leaseToken: string, _now?: Date) {
  return and(
    eq(researchSteps.id, stepId),
    eq(researchSteps.state, "running"),
    eq(researchSteps.leaseToken, leaseToken),
    // DATABASE time, not a caller-supplied Date.
    //
    // A worker that builds `now` just before its lease expires, then has the
    // statement reach Postgres after expiry, would still satisfy
    // `lease_until > supplied_old_now` — and complete a step it no longer owns.
    // That is the zombie-completion window the fence exists to close, so the
    // comparison has to happen against the server's clock at execution time.
    // clock_timestamp(), NOT CURRENT_TIMESTAMP.
    //
    // CURRENT_TIMESTAMP is TRANSACTION-START time in Postgres. A transaction that
    // opens just before a lease expires and then blocks — on a lock, on a slow
    // statement — still reads the old instant and passes the fence after the
    // lease has actually lapsed. clock_timestamp() reads the wall clock at
    // statement execution, which is the only reading that closes that window.
    sql`${researchSteps.leaseUntil} > clock_timestamp()`,
  );
}

/** Extend a lease mid-flight, under the same fence. */
export async function extendLease(input: {
  readonly stepId: string;
  readonly leaseToken: string;
  readonly now?: Date;
  readonly leaseMs?: number;
  readonly db?: Db;
}): Promise<Date | null> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();
  const until = leaseDeadline(now, input.leaseMs ?? DEFAULT_LEASE_MS);

  const rows = await db
    .update(researchSteps)
    .set({ leaseUntil: until })
    .where(fenceWhere(input.stepId, input.leaseToken, now))
    .returning({ id: researchSteps.id });

  return rows.length > 0 ? until : null;
}

export interface CompleteStepInput {
  readonly stepId: string;
  readonly leaseToken: string;
  readonly state: Extract<StepState, "succeeded" | "no_data" | "failed" | "dead" | "skipped">;
  readonly output?: unknown;
  readonly error?: unknown;
  readonly now?: Date;
  readonly db?: Db;
}

/**
 * Record a terminal outcome, fenced.
 *
 * Returns false when the fence rejected the write. That is not an error to
 * throw on: a zombie worker losing its race is the system working. The caller
 * logs it and discards its result.
 *
 * The `db` parameter is how side effects stay atomic with the state change —
 * the caller passes a transaction handle and inserts its outbox rows in the
 * same one, so a completion that is fenced out cannot leave an email behind.
 */
export async function completeStep(input: CompleteStepInput): Promise<boolean> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();

  const rows = await db
    .update(researchSteps)
    .set({
      state: input.state,
      outputJson: input.output === undefined ? null : toJsonColumn(input.output),
      errorJson: input.error === undefined ? null : toJsonColumn(redactValue(input.error)),
      finishedAt: now,
      leaseToken: null,
      leaseUntil: null,
    })
    .where(fenceWhere(input.stepId, input.leaseToken, now))
    .returning({ id: researchSteps.id, jobId: researchSteps.jobId, attempt: researchSteps.attempt });

  const row = rows[0];
  if (!row) {
    await appendStepEvent(db, {
      stepId: input.stepId,
      kind: "lease_lost",
      leaseToken: input.leaseToken,
      detail: { attemptedState: input.state },
      now,
    });
    return false;
  }

  await appendStepEvent(db, {
    stepId: row.id,
    jobId: row.jobId,
    kind: input.state === "succeeded" ? "succeeded" : input.state === "no_data" ? "no_data" : "failed",
    attempt: row.attempt,
    leaseToken: input.leaseToken,
    now,
  });
  return true;
}

/**
 * Record a failure and schedule (or refuse) a retry, fenced.
 *
 * The retry decision comes from planAfterFailure — permanent failures land in
 * `failed` immediately rather than burning the attempt budget on an error that
 * cannot change.
 */
export async function failStep(input: {
  readonly stepId: string;
  readonly leaseToken: string;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly error: unknown;
  readonly now?: Date;
  readonly backoff?: BackoffOptions;
  readonly db?: Db;
}): Promise<boolean> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();
  const plan = planAfterFailure({
    attempt: input.attempt,
    maxAttempts: input.maxAttempts,
    error: input.error,
    now,
    backoff: input.backoff,
  });

  const nextState = plan.state === "pending" ? "ready" : plan.state;

  const rows = await db
    .update(researchSteps)
    .set({
      state: nextState,
      availableAt: plan.availableAt,
      errorJson: toJsonColumn({
        code: plan.failure.code,
        class: plan.failure.class,
        message: plan.failure.message,
      }),
      finishedAt: plan.state === "pending" ? null : now,
      leaseToken: null,
      leaseUntil: null,
    })
    .where(fenceWhere(input.stepId, input.leaseToken, now))
    .returning({ id: researchSteps.id, jobId: researchSteps.jobId });

  const row = rows[0];
  if (!row) {
    await appendStepEvent(db, {
      stepId: input.stepId,
      kind: "lease_lost",
      leaseToken: input.leaseToken,
      detail: { attemptedState: nextState },
      now,
    });
    return false;
  }

  await appendStepEvent(db, {
    stepId: row.id,
    jobId: row.jobId,
    kind:
      plan.state === "pending"
        ? "retry_scheduled"
        : plan.state === "dead"
          ? "dead_lettered"
          : "failed",
    attempt: input.attempt,
    leaseToken: input.leaseToken,
    detail: { code: plan.failure.code, class: plan.failure.class, retryInMs: plan.retryInMs },
    now,
  });
  return true;
}

/**
 * Reap leases that have lapsed.
 *
 * Hygiene, NOT correctness. The fence already makes an expired worker's write
 * miss; this only returns the row to the queue promptly instead of waiting for
 * the worker that will never come back. Correctness must never depend on how
 * often this runs — that is precisely the assumption the `lease_until > now()`
 * condition exists to remove.
 */
export async function reapExpiredLeases(input: { readonly now?: Date; readonly db?: Db } = {}): Promise<number> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();

  const rows = await db
    .update(researchSteps)
    .set({ state: "ready", leaseToken: null, leaseUntil: null, workerId: null, availableAt: now })
    .where(and(eq(researchSteps.state, "running"), sql`${researchSteps.leaseUntil} <= clock_timestamp()`))
    .returning({ id: researchSteps.id });

  return rows.length;
}

/** Append-only forensics. Never throws into the caller's path. */
export async function appendStepEvent(
  db: Db,
  input: {
    readonly stepId: string;
    readonly jobId?: string | null;
    readonly kind: typeof stepEvents.$inferInsert.kind;
    readonly attempt?: number | null;
    readonly workerId?: string | null;
    readonly leaseToken?: string | null;
    readonly detail?: unknown;
    readonly now?: Date;
  },
): Promise<void> {
  try {
    await db.insert(stepEvents).values({
      stepId: input.stepId,
      jobId: input.jobId ?? null,
      kind: input.kind,
      attempt: input.attempt ?? null,
      workerId: input.workerId ?? null,
      // The token is an internal correlation value, not a credential; keeping
      // it is what makes a fenced-out write traceable to the worker that lost.
      leaseToken: input.leaseToken ?? null,
      detailJson: input.detail === undefined ? null : toJsonColumn(redactValue(input.detail)),
      occurredAt: input.now ?? new Date(),
    });
  } catch (error) {
    console.error("step_event_write_failed", JSON.stringify(redactValue({ error })));
  }
}
