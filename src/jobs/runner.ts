import type { AgentOutcome } from "@/contracts/evidence";
import { getDb, withTransaction, type Db } from "@/db/client";
import { redactValue } from "@/lib/redact";
import { DEFAULT_LEASE_MS } from "./fence";
import { stateForOutcome } from "./join";
import { enqueue, type EnqueueInput } from "./outbox";
import { claimNextStep, completeStep, failStep, type ClaimedStep } from "./steps";

/**
 * Executing one step.
 *
 * The shape below is the whole discipline, and its three phases are separated
 * deliberately:
 *
 *   1. CLAIM      — one statement, no transaction held afterwards.
 *   2. EXECUTE    — slow, external, NO DATABASE TRANSACTION OPEN.
 *   3. COMMIT     — one short transaction: the fenced state change plus every
 *                   side-effect intent, together.
 *
 * Phase 2 must not run inside a transaction. A model call can take thirty
 * seconds and an unreachable host can take the connect timeout; a transaction
 * held across either one pins a Postgres connection, blocks vacuum on the rows
 * it touched, and converts a slow vendor into a database outage. On a pooled
 * Neon endpoint with a handful of connections, a dozen concurrent steps doing
 * this is the entire pool.
 *
 * Phase 3 must be ONE transaction. The fenced completion and the outbox rows
 * commit together, so a zombie whose fence rejects cannot leave an email behind
 * — the rollback takes the intent with it.
 */

export interface StepContext {
  readonly step: ClaimedStep;
  readonly now: Date;
  /** Effects to enqueue if — and only if — this completion wins its fence. */
  readonly emit: (effect: Omit<EnqueueInput, "db" | "now">) => void;
}

export type StepHandler = (context: StepContext) => Promise<AgentOutcome<unknown>>;

export interface RunOutcome {
  readonly ran: boolean;
  readonly stepId?: string;
  readonly agentKey?: string;
  readonly state?: string;
  /** False when the fence rejected the write — i.e. this worker was a zombie. */
  readonly committed?: boolean;
}

export async function runOneStep(input: {
  readonly workerId: string;
  readonly handlers: Readonly<Record<string, StepHandler>>;
  readonly now?: Date;
  readonly leaseMs?: number;
  readonly db?: Db;
}): Promise<RunOutcome> {
  const claimedAt = input.now ?? new Date();
  const db = input.db ?? getDb();

  // -- 1. CLAIM ------------------------------------------------------------
  const step = await claimNextStep({
    workerId: input.workerId,
    now: claimedAt,
    leaseMs: input.leaseMs ?? DEFAULT_LEASE_MS,
    db,
  });
  if (!step) return { ran: false };

  const handler = input.handlers[step.agentKey];
  if (!handler) {
    // An unknown agent key is a deployment mismatch, not a transient fault.
    // Classified as permanent so it lands in `failed` immediately rather than
    // burning five attempts on a handler that will not appear.
    const error = Object.assign(new TypeError(`no handler for agent "${step.agentKey}"`), {
      status: 400,
    });
    await failStep({
      stepId: step.id,
      leaseToken: step.leaseToken,
      attempt: step.attempt,
      maxAttempts: step.maxAttempts,
      error,
      db,
    });
    return { ran: true, stepId: step.id, agentKey: step.agentKey, state: "failed", committed: true };
  }

  // -- 2. EXECUTE (no transaction) -----------------------------------------
  const pending: Omit<EnqueueInput, "db" | "now">[] = [];
  let outcome: AgentOutcome<unknown>;
  try {
    outcome = await handler({
      step,
      now: claimedAt,
      emit: (effect) => {
        pending.push(effect);
      },
    });
  } catch (error) {
    const committed = await failStep({
      stepId: step.id,
      leaseToken: step.leaseToken,
      attempt: step.attempt,
      maxAttempts: step.maxAttempts,
      error,
      now: new Date(),
      db,
    });
    if (!committed) {
      console.warn(
        "step_fence_rejected",
        JSON.stringify(redactValue({ stepId: step.id, agentKey: step.agentKey, phase: "failure" })),
      );
    }
    return { ran: true, stepId: step.id, agentKey: step.agentKey, state: "failed", committed };
  }

  // A transient agent-reported failure is a failure, not a completion: it goes
  // back through the retry planner rather than being written as terminal.
  if (outcome.status === "failed" && !outcome.permanent) {
    const committed = await failStep({
      stepId: step.id,
      leaseToken: step.leaseToken,
      attempt: step.attempt,
      maxAttempts: step.maxAttempts,
      error: Object.assign(new Error(outcome.reason), { code: "agent_transient" }),
      now: new Date(),
      db,
    });
    return { ran: true, stepId: step.id, agentKey: step.agentKey, state: "retry", committed };
  }

  // -- 3. COMMIT (one short transaction) -----------------------------------
  const finishedAt = new Date();
  const state = stateForOutcome(outcome) as "succeeded" | "no_data" | "failed";

  const committed = await withTransaction(async (tx) => {
    const won = await completeStep({
      stepId: step.id,
      leaseToken: step.leaseToken,
      state,
      output: outcome.status === "ok" ? { data: outcome.data, findings: outcome.findings } : null,
      error: outcome.status === "ok" ? undefined : { reason: outcome.reason },
      now: finishedAt,
      db: tx,
    });

    // The fence said no. Roll back — including every side-effect intent this
    // worker was about to enqueue. A zombie must leave no trace at all.
    if (!won) return false;

    for (const effect of pending) {
      await enqueue({ ...effect, now: finishedAt, db: tx });
    }
    return true;
  });

  if (!committed) {
    console.warn(
      "step_fence_rejected",
      JSON.stringify(
        redactValue({
          stepId: step.id,
          agentKey: step.agentKey,
          phase: "completion",
          discardedEffects: pending.length,
        }),
      ),
    );
  }

  return { ran: true, stepId: step.id, agentKey: step.agentKey, state, committed };
}
