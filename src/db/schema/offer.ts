import {
  bigint,
  date,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { axisEnum, componentKindEnum, offerproof } from "./_schema";
import { documents, engagements } from "./engagement";
import { employers } from "./entities";
import { sourcePassages } from "./evidence";
import { users } from "./identity";

export const workModeEnum = offerproof.enum("work_mode", [
  "onsite",
  "hybrid",
  "remote",
  "unknown",
]);

export const revisionSourceEnum = offerproof.enum("offer_revision_source", [
  "parser",
  "user_correction",
  "operator_correction",
]);

export const fieldOriginEnum = offerproof.enum("offer_field_origin", [
  "parser",
  "user",
  "default",
]);

export const recurrenceEnum = offerproof.enum("recurrence", ["annual", "one_time"]);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const offers = offerproof.table(
  "offers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "cascade" }),
    employerId: uuid("employer_id").references(() => employers.id, { onDelete: "set null" }),
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    employerName: text("employer_name").notNull(),
    roleTitle: text("role_title").notNull(),
    level: text("level"),
    locationLabel: text("location_label"),
    workMode: workModeEnum("work_mode").notNull().default("unknown"),
    currency: text("currency").notNull().default("USD"),
    startDate: date("start_date"),
    jurisdiction: text("jurisdiction"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("offers_engagement_idx").on(t.engagementId)],
);

/**
 * A correction never overwrites a parse. Every change is a new revision, so
 * "what did we tell the user, and from what inputs" stays answerable forever.
 */
export const offerRevisions = offerproof.table(
  "offer_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    offerId: uuid("offer_id")
      .notNull()
      .references(() => offers.id, { onDelete: "cascade" }),
    revisionNumber: integer("revision_number").notNull(),
    source: revisionSourceEnum("source").notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id),
    contractVersion: text("contract_version").notNull(),
    parsedJson: jsonb("parsed_json").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("offer_revisions_offer_number_key").on(t.offerId, t.revisionNumber),
    index("offer_revisions_offer_idx").on(t.offerId, t.revisionNumber),
  ],
);

export const offerComponents = offerproof.table(
  "offer_components",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    offerRevisionId: uuid("offer_revision_id")
      .notNull()
      .references(() => offerRevisions.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull().default(0),
    kind: componentKindEnum("kind").notNull(),
    /** Denormalized from AXIS_OF at write time so SQL aggregates need no join table. */
    axis: axisEnum("axis").notNull(),
    recurrence: recurrenceEnum("recurrence").notNull(),
    amountMicros: bigint("amount_micros", { mode: "bigint" }),
    currency: text("currency").notNull().default("USD"),
    /** Basis points of base salary, 0..100000. Integer by policy: no float money. */
    percentOfBaseBps: integer("percent_of_base_bps"),
    notes: text("notes"),
  },
  (t) => [
    unique("offer_components_revision_kind_ordinal_key").on(t.offerRevisionId, t.kind, t.ordinal),
    index("offer_components_revision_idx").on(t.offerRevisionId),
  ],
);

/**
 * Field-level provenance. `origin` plus `sourcePassageId` is what makes
 * "human-correctable" meaningful: we can always say who set a value and, when
 * the parser set it, exactly which quoted span it came from.
 */
export const offerFields = offerproof.table(
  "offer_fields",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    offerRevisionId: uuid("offer_revision_id")
      .notNull()
      .references(() => offerRevisions.id, { onDelete: "cascade" }),
    fieldPath: text("field_path").notNull(),
    valueJson: jsonb("value_json"),
    origin: fieldOriginEnum("origin").notNull(),
    sourcePassageId: uuid("source_passage_id").references(() => sourcePassages.id, {
      onDelete: "set null",
    }),
    /** 0..10000 basis points, or null when the origin is `user`. */
    confidenceBps: integer("confidence_bps"),
    correctedByUserId: uuid("corrected_by_user_id").references(() => users.id),
    correctedAt: ts("corrected_at"),
  },
  (t) => [
    unique("offer_fields_revision_path_key").on(t.offerRevisionId, t.fieldPath),
    index("offer_fields_revision_idx").on(t.offerRevisionId),
  ],
);
