import {
  bigint,
  bigserial,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { offerproof } from "./_schema";
import { engagements } from "./engagement";

export const jobStateEnum = offerproof.enum("job_state", [
  "pending",
  "running",
  "succeeded",
  "failed",
  "dead",
  "cancelled",
]);

/**
 * `no_data` is a SUCCESSFUL terminal state, distinct from `failed`. A join that
 * conflated the two would either block forever on an unavailable source or
 * treat "the registry has nothing" as an error worth retrying.
 */
export const stepStateEnum = offerproof.enum("step_state", [
  "pending",
  "ready",
  "running",
  "succeeded",
  "no_data",
  "failed",
  "dead",
  "skipped",
  "cancelled",
]);

export const dependencyKindEnum = offerproof.enum("dependency_kind", ["required", "optional"]);

export const outboxKindEnum = offerproof.enum("outbox_kind", [
  "email",
  "billing",
  "delivery",
  "webhook",
]);

export const outboxStateEnum = offerproof.enum("outbox_state", [
  "pending",
  "sending",
  "sent",
  "dead",
]);

export const usageKindEnum = offerproof.enum("usage_kind", [
  "model_tokens",
  "source_fetch",
  "document_page",
  "email_send",
]);

export const stepEventKindEnum = offerproof.enum("step_event_kind", [
  "claimed",
  "lease_extended",
  "lease_lost",
  "succeeded",
  "no_data",
  "failed",
  "retry_scheduled",
  "dead_lettered",
  "cancelled",
]);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const researchJobs = offerproof.table(
  "research_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "cascade" }),
    state: jobStateEnum("state").notNull().default("pending"),
    dagVersion: text("dag_version").notNull(),
    attempt: integer("attempt").notNull().default(0),
    /** Enqueueing the same logical job twice is a unique-violation, not a duplicate run. */
    idempotencyKey: text("idempotency_key").notNull(),
    leaseToken: text("lease_token"),
    leaseUntil: ts("lease_until"),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
    errorJson: jsonb("error_json"),
    cancelledAt: ts("cancelled_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("research_jobs_idempotency_key").on(t.idempotencyKey),
    index("research_jobs_claim_idx").on(t.state, t.createdAt),
    index("research_jobs_engagement_idx").on(t.engagementId),
  ],
);

/**
 * The unit of work and the unit of idempotency.
 *
 * `unique(jobId, agentKey, inputHash, stepVersion)` is the whole retry story:
 * the same agent, over the same inputs, at the same version, can only exist
 * once per job. Re-planning a DAG is therefore safe and repeatable.
 */
export const researchSteps = offerproof.table(
  "research_steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => researchJobs.id, { onDelete: "cascade" }),
    agentKey: text("agent_key").notNull(),
    state: stepStateEnum("state").notNull().default("pending"),
    stepVersion: text("step_version").notNull(),
    inputHash: text("input_hash").notNull(),
    inputJson: jsonb("input_json"),
    outputJson: jsonb("output_json"),
    attempt: integer("attempt").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    leaseToken: text("lease_token"),
    workerId: text("worker_id"),
    leaseUntil: ts("lease_until"),
    availableAt: ts("available_at").notNull().defaultNow(),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
    errorJson: jsonb("error_json"),
  },
  (t) => [
    unique("research_steps_idempotency_key").on(
      t.jobId,
      t.agentKey,
      t.inputHash,
      t.stepVersion,
    ),
    index("research_steps_claim_idx").on(t.state, t.availableAt),
    index("research_steps_job_idx").on(t.jobId, t.state),
    index("research_steps_lease_idx").on(t.leaseUntil),
  ],
);

export const researchStepDependencies = offerproof.table(
  "research_step_dependencies",
  {
    stepId: uuid("step_id")
      .notNull()
      .references(() => researchSteps.id, { onDelete: "cascade" }),
    dependsOnStepId: uuid("depends_on_step_id")
      .notNull()
      .references(() => researchSteps.id, { onDelete: "cascade" }),
    dependencyKind: dependencyKindEnum("dependency_kind").notNull().default("required"),
  },
  (t) => [
    primaryKey({
      name: "research_step_dependencies_pkey",
      columns: [t.stepId, t.dependsOnStepId],
    }),
    index("research_step_dependencies_reverse_idx").on(t.dependsOnStepId),
  ],
);

/**
 * One row per model invocation attempt. `promptRedactedJson` is written through
 * the redactor — the raw prompt, which contains the user's salary and email,
 * never reaches this table.
 */
export const agentRuns = offerproof.table(
  "agent_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    stepId: uuid("step_id")
      .notNull()
      .references(() => researchSteps.id, { onDelete: "cascade" }),
    attempt: integer("attempt").notNull(),
    correlationId: text("correlation_id").notNull(),
    provider: text("provider"),
    model: text("model"),
    modelRevision: text("model_revision"),
    contractVersion: text("contract_version").notNull(),
    promptVersion: text("prompt_version").notNull(),
    policyVersion: text("policy_version").notNull(),
    inputHash: text("input_hash").notNull(),
    outputHash: text("output_hash"),
    promptRedactedJson: jsonb("prompt_redacted_json"),
    outputJson: jsonb("output_json"),
    startedAt: ts("started_at").notNull().defaultNow(),
    completedAt: ts("completed_at"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    cachedInputTokens: integer("cached_input_tokens"),
    costMicrounits: bigint("cost_microunits", { mode: "bigint" }),
    finishReason: text("finish_reason"),
    sanitizedErrorJson: jsonb("sanitized_error_json"),
  },
  (t) => [
    unique("agent_runs_step_attempt_key").on(t.stepId, t.attempt),
    index("agent_runs_step_idx").on(t.stepId),
  ],
);

/** Append-only. The forensic record of every lease transition. */
export const stepEvents = offerproof.table(
  "step_events",
  {
    seq: bigserial("seq", { mode: "bigint" }).primaryKey(),
    stepId: uuid("step_id")
      .notNull()
      .references(() => researchSteps.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").references(() => researchJobs.id, { onDelete: "cascade" }),
    kind: stepEventKindEnum("kind").notNull(),
    attempt: integer("attempt"),
    workerId: text("worker_id"),
    leaseToken: text("lease_token"),
    detailJson: jsonb("detail_json"),
    occurredAt: ts("occurred_at").notNull().defaultNow(),
  },
  (t) => [index("step_events_step_idx").on(t.stepId, t.seq)],
);

export const usageEvents = offerproof.table(
  "usage_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id").references(() => engagements.id, { onDelete: "set null" }),
    jobId: uuid("job_id").references(() => researchJobs.id, { onDelete: "set null" }),
    stepId: uuid("step_id").references(() => researchSteps.id, { onDelete: "set null" }),
    agentRunId: uuid("agent_run_id").references(() => agentRuns.id, { onDelete: "set null" }),
    kind: usageKindEnum("kind").notNull(),
    quantity: bigint("quantity", { mode: "bigint" }).notNull().default(0n),
    costMicrounits: bigint("cost_microunits", { mode: "bigint" }).notNull().default(0n),
    /** At-least-once execution means the same usage can be reported twice. */
    dedupeKey: text("dedupe_key").notNull(),
    occurredAt: ts("occurred_at").notNull().defaultNow(),
  },
  (t) => [
    unique("usage_events_dedupe_key").on(t.dedupeKey),
    index("usage_events_engagement_idx").on(t.engagementId, t.occurredAt),
  ],
);

/**
 * The transactional outbox. EVERY externally-visible side effect goes here.
 *
 * A retryable step must never send an email directly: the step can be executed
 * twice (at-least-once), and the second execution would send a second email.
 * Writing an outbox row inside the step's own transaction makes the intent
 * atomic with the state change, and `dedupeKey` makes the delivery once.
 */
export const outboxMessages = offerproof.table(
  "outbox_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id").references(() => engagements.id, { onDelete: "set null" }),
    kind: outboxKindEnum("kind").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    payloadJson: jsonb("payload_json").notNull(),
    state: outboxStateEnum("state").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(8),
    availableAt: ts("available_at").notNull().defaultNow(),
    leaseToken: text("lease_token"),
    leaseUntil: ts("lease_until"),
    sentAt: ts("sent_at"),
    deadAt: ts("dead_at"),
    errorJson: jsonb("error_json"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("outbox_messages_dedupe_key").on(t.dedupeKey),
    index("outbox_messages_claim_idx").on(t.state, t.availableAt),
  ],
);
