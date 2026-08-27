import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { dataClassEnum, offerproof, policyNameEnum } from "./_schema";
import { employers } from "./entities";
import { users } from "./identity";

export const engagementStateEnum = offerproof.enum("engagement_state", [
  "intake",
  "parsing",
  "review",
  "research",
  "drafting",
  "approval",
  "delivered",
  "negotiating",
  "closed",
  "abandoned",
]);

export const documentKindEnum = offerproof.enum("document_kind", [
  "offer_letter",
  "equity_agreement",
  "handbook",
  "email_thread",
  "other",
]);

export const malwareScanStateEnum = offerproof.enum("malware_scan_state", [
  "pending",
  "clean",
  "infected",
  "skipped",
  "error",
]);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/**
 * The root aggregate.
 *
 * NOTE the `unique(id, data_class)`. It is redundant as a uniqueness statement
 * — `id` is already the PK — and exists solely so that a composite foreign key
 * elsewhere can target `(id, data_class)`. That is the mechanism by which demo
 * data is structurally barred from the benchmark corpus.
 */
export const engagements = offerproof.table(
  "engagements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    employerId: uuid("employer_id").references(() => employers.id, { onDelete: "set null" }),
    dataClass: dataClassEnum("data_class").notNull().default("customer"),
    state: engagementStateEnum("state").notNull().default("intake"),
    deadlineAt: ts("deadline_at"),
    contractVersion: text("contract_version").notNull(),
    policyVersion: text("policy_version").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    closedAt: ts("closed_at"),
  },
  (t) => [
    unique("engagements_id_data_class_key").on(t.id, t.dataClass),
    index("engagements_user_idx").on(t.userId, t.createdAt),
    index("engagements_state_idx").on(t.state, t.deadlineAt),
  ],
);

export const engagementPreferences = offerproof.table(
  "engagement_preferences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "cascade" }),
    currency: text("currency").notNull().default("USD"),
    targetRecurringMicros: bigint("target_recurring_micros", { mode: "bigint" }),
    minimumRecurringMicros: bigint("minimum_recurring_micros", { mode: "bigint" }),
    targetOneTimeMicros: bigint("target_one_time_micros", { mode: "bigint" }),
    allowSubstitution: boolean("allow_substitution").notNull().default(false),
    authorizeStretch: boolean("authorize_stretch").notNull().default(false),
    bridgeYears: integer("bridge_years").notNull().default(4),
    riskPosture: policyNameEnum("risk_posture").notNull().default("balanced"),
    componentPriorityJson: jsonb("component_priority_json"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [unique("engagement_preferences_engagement_key").on(t.engagementId)],
);

/**
 * `unique(engagementId, contentSha256)` makes a re-upload of the identical
 * file a no-op instead of a second parse and a second bill.
 */
export const documents = offerproof.table(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "cascade" }),
    kind: documentKindEnum("kind").notNull().default("offer_letter"),
    blobKey: text("blob_key").notNull(),
    contentSha256: text("content_sha256").notNull(),
    mediaType: text("media_type").notNull(),
    byteLength: bigint("byte_length", { mode: "bigint" }).notNull(),
    pageCount: integer("page_count"),
    malwareScanState: malwareScanStateEnum("malware_scan_state").notNull().default("pending"),
    uploadedAt: ts("uploaded_at").notNull().defaultNow(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [
    unique("documents_engagement_content_key").on(t.engagementId, t.contentSha256),
    index("documents_engagement_idx").on(t.engagementId),
  ],
);
