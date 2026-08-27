import {
  bigint,
  foreignKey,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { axisEnum, componentKindEnum, offerproof, policyNameEnum } from "./_schema";
import { calculations } from "./analysis";
import { briefs } from "./brief";
import { documents, engagements } from "./engagement";
import { users } from "./identity";

export const counterofferStateEnum = offerproof.enum("counteroffer_state", [
  "draft",
  "sent",
  "responded",
  "withdrawn",
]);

export const verdictEnum = offerproof.enum("verdict", [
  "accept",
  "counter",
  "counter_hard",
  "walk",
]);

export const negotiationEventKindEnum = offerproof.enum("negotiation_event_kind", [
  "sent",
  "employer_response",
  "user_note",
  "call_logged",
  "deadline_extended",
]);

export const outcomeStateEnum = offerproof.enum("outcome_state", [
  "accepted",
  "declined",
  "rescinded",
  "expired",
  "unknown",
]);

/**
 * How much we actually know. A self-reported raise is NOT the same evidence
 * class as a countersigned letter, and the benchmark must be able to tell them
 * apart without re-litigating each row.
 */
export const verificationLevelEnum = offerproof.enum("verification_level", [
  "self_reported",
  "document_supported",
  "operator_verified",
]);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const counteroffers = offerproof.table(
  "counteroffers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "cascade" }),
    briefId: uuid("brief_id").references(() => briefs.id, { onDelete: "set null" }),
    version: integer("version").notNull(),
    state: counterofferStateEnum("state").notNull().default("draft"),
    policyName: policyNameEnum("policy_name").notNull(),
    /** λ in basis points. 0.5 is stored as 5000 — never as a float. */
    lambdaBps: integer("lambda_bps").notNull(),
    verdict: verdictEnum("verdict").notNull(),
    openingAnchorRecurringMicros: bigint("opening_anchor_recurring_micros", { mode: "bigint" }),
    requestedBaseSalaryMicros: bigint("requested_base_salary_micros", { mode: "bigint" }),
    currency: text("currency").notNull().default("USD"),
    createdAt: ts("created_at").notNull().defaultNow(),
    sentAt: ts("sent_at"),
  },
  (t) => [
    unique("counteroffers_engagement_version_key").on(t.engagementId, t.version),
    index("counteroffers_engagement_idx").on(t.engagementId, t.state),
  ],
);

export const counterComponents = offerproof.table(
  "counter_components",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    counterofferId: uuid("counteroffer_id")
      .notNull()
      .references(() => counteroffers.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    axis: axisEnum("axis").notNull(),
    kind: componentKindEnum("kind"),
    label: text("label").notNull(),
    deltaMicros: bigint("delta_micros", { mode: "bigint" }).notNull(),
    /** delta PLUS what the offer already contains — the number actually spoken aloud. */
    absoluteAskMicros: bigint("absolute_ask_micros", { mode: "bigint" }).notNull(),
    currency: text("currency").notNull().default("USD"),
    rationale: text("rationale").notNull(),
    calculationId: uuid("calculation_id").references(() => calculations.id, {
      onDelete: "set null",
    }),
  },
  (t) => [unique("counter_components_counteroffer_ordinal_key").on(t.counterofferId, t.ordinal)],
);

/** Append-only timeline. */
export const negotiationEvents = offerproof.table(
  "negotiation_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "cascade" }),
    counterofferId: uuid("counteroffer_id").references(() => counteroffers.id, {
      onDelete: "set null",
    }),
    kind: negotiationEventKindEnum("kind").notNull(),
    detailJson: jsonb("detail_json"),
    recordedByUserId: uuid("recorded_by_user_id").references(() => users.id),
    occurredAt: ts("occurred_at").notNull().defaultNow(),
  },
  (t) => [index("negotiation_events_engagement_idx").on(t.engagementId, t.occurredAt)],
);

/**
 * One outcome per engagement. The extra `unique(id, engagementId)` exists so
 * `outcomeComponents` can carry a composite FK and be structurally unable to
 * attach a component to an outcome from a different engagement.
 */
export const outcomes = offerproof.table(
  "outcomes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "cascade" }),
    state: outcomeStateEnum("state").notNull().default("unknown"),
    overallVerification: verificationLevelEnum("overall_verification")
      .notNull()
      .default("self_reported"),
    acceptedAt: ts("accepted_at"),
    reportedAt: ts("reported_at").notNull().defaultNow(),
    verifiedByUserId: uuid("verified_by_user_id").references(() => users.id),
    note: text("note"),
  },
  (t) => [
    unique("outcomes_engagement_key").on(t.engagementId),
    unique("outcomes_id_engagement_key").on(t.id, t.engagementId),
  ],
);

export const outcomeComponents = offerproof.table(
  "outcome_components",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    outcomeId: uuid("outcome_id").notNull(),
    engagementId: uuid("engagement_id").notNull(),
    axis: axisEnum("axis").notNull(),
    kind: componentKindEnum("kind"),
    beforeMicros: bigint("before_micros", { mode: "bigint" }).notNull(),
    afterMicros: bigint("after_micros", { mode: "bigint" }).notNull(),
    currency: text("currency").notNull().default("USD"),
    verification: verificationLevelEnum("verification").notNull().default("self_reported"),
  },
  (t) => [
    foreignKey({
      name: "outcome_components_outcome_engagement_fkey",
      columns: [t.outcomeId, t.engagementId],
      foreignColumns: [outcomes.id, outcomes.engagementId],
    }).onDelete("cascade"),
    index("outcome_components_outcome_idx").on(t.outcomeId),
  ],
);

export const outcomeEvidence = offerproof.table(
  "outcome_evidence",
  {
    outcomeId: uuid("outcome_id")
      .notNull()
      .references(() => outcomes.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "restrict" }),
    note: text("note"),
  },
  (t) => [primaryKey({ name: "outcome_evidence_pkey", columns: [t.outcomeId, t.documentId] })],
);
