import {
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import {
  evidenceRelationEnum,
  materialityEnum,
  offerproof,
  provenanceClassEnum,
} from "./_schema";
import { engagements } from "./engagement";
import { sourcePassages } from "./evidence";
import { researchJobs, researchSteps } from "./jobs";

export const findingKindEnum = offerproof.enum("finding_kind", [
  "layoff_event",
  "warn_filing",
  "restructuring_charge",
  "going_concern",
  "leadership_change",
  "funding_event",
  "comp_datapoint",
  "contract_clause",
  "equity_term",
  "leverage_signal",
]);

export const severityEnum = offerproof.enum("severity", [
  "critical",
  "high",
  "medium",
  "low",
  "good",
]);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const findings = offerproof.table(
  "findings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").references(() => researchJobs.id, { onDelete: "set null" }),
    stepId: uuid("step_id").references(() => researchSteps.id, { onDelete: "set null" }),
    /** Stable within an engagement, so an at-least-once re-run upserts rather than duplicates. */
    key: text("key").notNull(),
    agentKey: text("agent_key").notNull(),
    kind: findingKindEnum("kind").notNull(),
    severity: severityEnum("severity").notNull(),
    title: text("title").notNull(),
    /** Stated as fact, never as conclusion. Enforced by review, recorded here verbatim. */
    statement: text("statement").notNull(),
    confidenceBps: integer("confidence_bps").notNull().default(0),
    materiality: materialityEnum("materiality").notNull(),
    provenanceClass: provenanceClassEnum("provenance_class").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("findings_engagement_key_key").on(t.engagementId, t.key),
    index("findings_engagement_idx").on(t.engagementId, t.severity),
  ],
);

/** A finding with no row here does not render. That is the citation rule. */
export const findingEvidence = offerproof.table(
  "finding_evidence",
  {
    findingId: uuid("finding_id")
      .notNull()
      .references(() => findings.id, { onDelete: "cascade" }),
    passageId: uuid("passage_id")
      .notNull()
      .references(() => sourcePassages.id, { onDelete: "restrict" }),
    relation: evidenceRelationEnum("relation").notNull().default("supports"),
    ordinal: integer("ordinal").notNull().default(0),
  },
  (t) => [
    primaryKey({ name: "finding_evidence_pkey", columns: [t.findingId, t.passageId] }),
    index("finding_evidence_passage_idx").on(t.passageId),
  ],
);

/**
 * A recorded execution of a deterministic engine. `inputSha256`/`outputSha256`
 * let a later reader re-run the engine at the same version and prove the number
 * in the brief is the number the engine produced.
 */
export const calculations = offerproof.table(
  "calculations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "cascade" }),
    engineKey: text("engine_key").notNull(),
    engineVersion: text("engine_version").notNull(),
    inputJson: jsonb("input_json").notNull(),
    inputSha256: text("input_sha256").notNull(),
    outputJson: jsonb("output_json").notNull(),
    outputSha256: text("output_sha256").notNull(),
    computedAt: ts("computed_at").notNull().defaultNow(),
  },
  (t) => [
    unique("calculations_engagement_engine_input_key").on(
      t.engagementId,
      t.engineKey,
      t.engineVersion,
      t.inputSha256,
    ),
    index("calculations_engagement_idx").on(t.engagementId),
  ],
);
