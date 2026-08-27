import { contentHash } from "@/db/json";

/**
 * Idempotency keys.
 *
 * EXECUTION IS AT-LEAST-ONCE. That is not a defect to be engineered away — it
 * is the only honest guarantee a lease-based queue can offer, because a worker
 * can always complete its work and die before recording that it did. Every
 * write downstream of a step must therefore be safe to perform twice, and the
 * mechanism is a stable key plus a unique constraint.
 */

/**
 * The input hash for a step.
 *
 * Canonical (sorted keys) and wire-encoded, so a bigint microunit hashes as its
 * decimal string and two structurally identical inputs cannot differ by key
 * order. If this hash were unstable, a retry would look like a different step
 * and the unique constraint would let it run twice.
 */
export function stepInputHash(input: unknown): string {
  return contentHash(input);
}

/**
 * The logical identity of a unit of work: (engagement, agent, inputs, version).
 *
 * The DATABASE constraint is `unique(job_id, agent_key, input_hash,
 * step_version)`, which is a refinement of this — a job belongs to exactly one
 * engagement. The two differ deliberately. Re-planning a DAG for an engagement
 * (a corrected offer, a fresh research pass) creates a NEW job and SHOULD
 * re-run its steps, so step identity is scoped to the job. What must not happen
 * twice is the externally visible effect, and that is de-duplicated at
 * engagement scope on the outbox — see `outboxDedupeKey`.
 */
export function stepIdempotencyKey(input: {
  readonly engagementId: string;
  readonly agentKey: string;
  readonly inputHash: string;
  readonly stepVersion: string;
}): string {
  return [input.engagementId, input.agentKey, input.inputHash, input.stepVersion].join(":");
}

/** One job per (engagement, DAG version, trigger). Re-enqueueing collides. */
export function jobIdempotencyKey(input: {
  readonly engagementId: string;
  readonly dagVersion: string;
  readonly trigger: string;
}): string {
  return [input.engagementId, input.dagVersion, input.trigger].join(":");
}

/**
 * The dedupe key for a side effect.
 *
 * This is the one that stops a customer receiving two "your brief is ready"
 * emails because a worker was retried. It is deliberately built from the
 * BUSINESS identity of the effect — this engagement, this kind of message,
 * this subject — and NOT from the step attempt, because the whole point is that
 * two different attempts of the same step must produce the same key and
 * therefore the same single row.
 */
export function outboxDedupeKey(input: {
  readonly kind: string;
  readonly engagementId: string;
  readonly subject: string;
  /** Anything that legitimately makes this a distinct message (e.g. brief version). */
  readonly discriminator?: string | number | null;
}): string {
  const parts = [input.kind, input.engagementId, input.subject];
  if (input.discriminator !== undefined && input.discriminator !== null) {
    parts.push(String(input.discriminator));
  }
  return parts.join(":");
}

/**
 * Usage and billing dedupe.
 *
 * Scoped to (step, attempt) rather than to the step, because a genuine second
 * attempt genuinely did cost a second model call and we would be under-billing
 * ourselves to collapse them. What it prevents is the same attempt being
 * recorded twice by a retried completion.
 */
export function usageDedupeKey(input: {
  readonly stepId: string;
  readonly attempt: number;
  readonly kind: string;
}): string {
  return [input.kind, input.stepId, String(input.attempt)].join(":");
}

/** Lease tokens are opaque and unique per claim. */
export function newLeaseToken(): string {
  return crypto.randomUUID();
}
