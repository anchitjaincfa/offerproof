import { eq, inArray, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { toJsonColumn } from "@/db/json";
import { researchJobs, researchSteps } from "@/db/schema";
import { purgeExpiredBuckets } from "@/lib/ratelimit";
import { evaluateJobCompletion, evaluateJoin, type DependencyView, type StepState } from "./join";
import { claimMessages, markFailed, markSent, reapExpiredMessageLeases, type ClaimedMessage } from "./outbox";
import { runOneStep, type StepHandler } from "./runner";
import { appendStepEvent, reapExpiredLeases } from "./steps";

/**
 * The tick.
 *
 * A cron-driven coordinator rather than a long-lived daemon, because the
 * deployment target is serverless and a process that expects to live for hours
 * does not exist there. Every phase is therefore idempotent and bounded: a tick
 * that is invoked twice concurrently, or that is killed halfway, leaves the
 * queue in a state the next tick can pick up.
 *
 * Ordering is deliberate:
 *   1. reap  — return lapsed leases to the queue before deciding what is ready
 *   2. plan  — promote steps whose dependencies have settled
 *   3. run   — execute claimed steps until the time budget runs out
 *   4. send  — drain the outbox
 *   5. close — roll finished steps up into their jobs
 *   6. sweep — expire rate-limit buckets
 */

export interface TickResult {
  readonly reapedSteps: number;
  readonly reapedMessages: number;
  readonly promoted: number;
  readonly skipped: number;
  readonly ran: number;
  readonly fencedOut: number;
  readonly sent: number;
  readonly failedSends: number;
  readonly closedJobs: number;
  readonly purgedBuckets: number;
  readonly budgetExhausted: boolean;
}

export type MessageSender = (message: ClaimedMessage) => Promise<void>;

export interface TickInput {
  readonly workerId: string;
  readonly handlers?: Readonly<Record<string, StepHandler>>;
  readonly send?: MessageSender;
  readonly now?: Date;
  /** Stop claiming new work once this much wall time has been spent. */
  readonly budgetMs?: number;
  readonly maxSteps?: number;
  readonly maxMessages?: number;
  readonly db?: Db;
}

/**
 * Promote `pending` steps whose dependencies have settled.
 *
 * This is where the join rule lives in practice: a step is promoted once every
 * dependency is TERMINAL, which includes `no_data` and permanent `failed`. A
 * step whose required inputs all ended without data is marked `skipped` rather
 * than run — `skipped` is itself terminal, so the DAG drains instead of hanging
 * on a source that was never going to answer.
 */
export async function promoteReadySteps(input: {
  readonly now?: Date;
  readonly db?: Db;
  readonly limit?: number;
}): Promise<{ promoted: number; skipped: number }> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();
  const limit = input.limit ?? 200;

  const rows = await db.execute<{
    id: string;
    job_id: string;
    agent_key: string;
    dependencies: { agentKey: string; state: StepState; kind: "required" | "optional"; stepId: string }[] | null;
  }>(sql`
    SELECT s.id,
           s.job_id,
           s.agent_key,
           COALESCE(
             json_agg(
               json_build_object(
                 'stepId',   d.depends_on_step_id,
                 'agentKey', dep.agent_key,
                 'state',    dep.state,
                 'kind',     d.dependency_kind
               )
             ) FILTER (WHERE d.depends_on_step_id IS NOT NULL),
             '[]'::json
           ) AS dependencies
      FROM "offerproof"."research_steps" AS s
      LEFT JOIN "offerproof"."research_step_dependencies" AS d ON d.step_id = s.id
      LEFT JOIN "offerproof"."research_steps" AS dep ON dep.id = d.depends_on_step_id
     WHERE s.state = 'pending'
       AND s.available_at <= ${now}
     GROUP BY s.id
     LIMIT ${limit}
  `);

  let promoted = 0;
  let skipped = 0;

  for (const row of rows) {
    const dependencies: DependencyView[] = (row.dependencies ?? []).map((d) => ({
      stepId: d.stepId,
      agentKey: d.agentKey,
      state: d.state,
      kind: d.kind,
    }));
    const verdict = evaluateJoin(dependencies);

    if (verdict.kind === "waiting") continue;

    if (verdict.kind === "cancelled") {
      await db
        .update(researchSteps)
        .set({ state: "cancelled", finishedAt: now })
        .where(eq(researchSteps.id, row.id));
      skipped += 1;
      await appendStepEvent(db, { stepId: row.id, jobId: row.job_id, kind: "cancelled", now });
      continue;
    }

    if (verdict.kind === "unsatisfiable") {
      await db
        .update(researchSteps)
        .set({
          state: "skipped",
          finishedAt: now,
          errorJson: toJsonColumn({ code: "unsatisfiable", message: verdict.reason }),
        })
        .where(eq(researchSteps.id, row.id));
      skipped += 1;
      await appendStepEvent(db, {
        stepId: row.id,
        jobId: row.job_id,
        kind: "no_data",
        detail: { reason: verdict.reason },
        now,
      });
      continue;
    }

    await db
      .update(researchSteps)
      .set({ state: "ready", availableAt: now })
      .where(eq(researchSteps.id, row.id));
    promoted += 1;
  }

  return { promoted, skipped };
}

/** Roll terminal step states up into their job. */
export async function closeFinishedJobs(input: { readonly now?: Date; readonly db?: Db }): Promise<number> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();

  const open = await db
    .select({ id: researchJobs.id })
    .from(researchJobs)
    .where(inArray(researchJobs.state, ["pending", "running"]))
    .limit(100);

  let closed = 0;
  for (const job of open) {
    const steps = await db
      .select({ state: researchSteps.state })
      .from(researchSteps)
      .where(eq(researchSteps.jobId, job.id));

    const verdict = evaluateJobCompletion(steps.map((s) => s.state as StepState));
    if (!verdict.done) continue;

    await db
      .update(researchJobs)
      .set({
        state: verdict.state === "running" ? "running" : verdict.state,
        finishedAt: now,
        updatedAt: now,
      })
      .where(eq(researchJobs.id, job.id));
    closed += 1;
  }
  return closed;
}

export async function tick(input: TickInput): Promise<TickResult> {
  const now = input.now ?? new Date();
  const db = input.db ?? getDb();
  const startedAt = Date.now();
  const budgetMs = input.budgetMs ?? 45_000;
  const maxSteps = input.maxSteps ?? 10;
  const maxMessages = input.maxMessages ?? 20;
  const handlers = input.handlers ?? {};

  const outOfTime = () => Date.now() - startedAt > budgetMs;

  // 1. Reap. Hygiene only — the fence, not this, is what makes a zombie's
  //    write miss.
  const reapedSteps = await reapExpiredLeases({ now, db });
  const reapedMessages = await reapExpiredMessageLeases({ now, db });

  // 2. Plan.
  const { promoted, skipped } = await promoteReadySteps({ now, db });

  // 3. Run.
  let ran = 0;
  let fencedOut = 0;
  while (ran < maxSteps && !outOfTime()) {
    const outcome = await runOneStep({ workerId: input.workerId, handlers, db });
    if (!outcome.ran) break;
    ran += 1;
    if (outcome.committed === false) fencedOut += 1;
  }

  // 4. Send. Each delivery is its own external call, made with NO transaction
  //    open — the claim, the send, and the acknowledgement are three separate
  //    steps for exactly that reason.
  let sent = 0;
  let failedSends = 0;
  if (input.send && !outOfTime()) {
    const messages = await claimMessages({ limit: maxMessages, now, db });
    for (const message of messages) {
      if (outOfTime()) break;
      try {
        await input.send(message);
        const acked = await markSent({
          id: message.id,
          leaseToken: message.leaseToken,
          db,
          // A delivered login email's payload is a live magic link. Keep the
          // row for the audit trail, drop the credential.
          clearPayload: message.kind === "email",
        });
        if (acked) sent += 1;
      } catch (error) {
        await markFailed({
          id: message.id,
          leaseToken: message.leaseToken,
          attempts: message.attempts,
          maxAttempts: message.maxAttempts,
          error,
          db,
        });
        failedSends += 1;
      }
    }
  }

  // 5. Close.
  const closedJobs = await closeFinishedJobs({ now, db });

  // 6. Sweep.
  const purgedBuckets = await purgeExpiredBuckets({ now, db });

  return {
    reapedSteps,
    reapedMessages,
    promoted,
    skipped,
    ran,
    fencedOut,
    sent,
    failedSends,
    closedJobs,
    purgedBuckets,
    budgetExhausted: outOfTime(),
  };
}
