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
import { offerproof, provenanceClassEnum } from "./_schema";
import { users } from "./identity";

export const sourceKindEnum = offerproof.enum("source_kind", [
  "sec_edgar",
  "state_warn",
  "bls_oews",
  "dol_disclosure",
  "careeronestop",
  "gdelt",
  "user_document",
  "internal_ledger",
]);

export const freshnessStateEnum = offerproof.enum("freshness_state", [
  "fresh",
  "stale",
  "expired",
  "unknown",
]);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const sources = offerproof.table(
  "sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    kind: sourceKindEnum("kind").notNull(),
    canonicalUri: text("canonical_uri").notNull(),
    publisher: text("publisher").notNull(),
    provenanceClass: provenanceClassEnum("provenance_class").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [unique("sources_key_key").on(t.key)],
);

/**
 * IMMUTABLE. A re-fetch that returns different bytes creates a NEW snapshot;
 * nothing ever UPDATEs one. That is what makes a citation reproducible: the
 * brief points at the exact bytes that existed when the claim was made, and a
 * later correction is visible as a second row rather than a silent rewrite.
 */
export const sourceSnapshots = offerproof.table(
  "source_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "restrict" }),
    fetchedAt: ts("fetched_at").notNull().defaultNow(),
    publishedAt: ts("published_at"),
    httpStatus: integer("http_status"),
    contentSha256: text("content_sha256").notNull(),
    byteLength: bigint("byte_length", { mode: "bigint" }),
    blobKey: text("blob_key"),
    provenanceClass: provenanceClassEnum("provenance_class").notNull(),
    freshnessState: freshnessStateEnum("freshness_state").notNull().default("unknown"),
    reviewedAt: ts("reviewed_at"),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
    retrievalMetaJson: jsonb("retrieval_meta_json"),
  },
  (t) => [
    unique("source_snapshots_source_content_key").on(t.sourceId, t.contentSha256),
    index("source_snapshots_source_fetched_idx").on(t.sourceId, t.fetchedAt),
  ],
);

/**
 * The quoted span. `exactText` is stored verbatim and hashed, so a rendered
 * citation can be proven byte-identical to what the source said.
 */
export const sourcePassages = offerproof.table(
  "source_passages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => sourceSnapshots.id, { onDelete: "restrict" }),
    passageOrdinal: integer("passage_ordinal").notNull(),
    exactText: text("exact_text").notNull(),
    exactTextSha256: text("exact_text_sha256").notNull(),
    /** { page, charStart, charEnd, selector, ... } — enough to re-find the span. */
    locatorJson: jsonb("locator_json").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("source_passages_snapshot_ordinal_key").on(t.snapshotId, t.passageOrdinal),
    index("source_passages_snapshot_idx").on(t.snapshotId),
  ],
);

/**
 * Compensation observations extracted from a snapshot. Money is bigint
 * microunits; percentiles that arrive as floats are converted once, here.
 */
export const compDatapoints = offerproof.table(
  "comp_datapoints",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => sourceSnapshots.id, { onDelete: "restrict" }),
    passageId: uuid("passage_id").references(() => sourcePassages.id, { onDelete: "set null" }),
    roleFamily: text("role_family").notNull(),
    level: text("level"),
    geoCode: text("geo_code"),
    currency: text("currency").notNull().default("USD"),
    p25Micros: bigint("p25_micros", { mode: "bigint" }),
    p50Micros: bigint("p50_micros", { mode: "bigint" }),
    p75Micros: bigint("p75_micros", { mode: "bigint" }),
    sampleSize: integer("sample_size"),
    effectiveDate: date("effective_date"),
    /** 0..10000. Basis points, never a float: this feeds a reproducible hash. */
    mappingConfidenceBps: integer("mapping_confidence_bps").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("comp_datapoints_lookup_idx").on(t.roleFamily, t.level, t.geoCode),
    index("comp_datapoints_snapshot_idx").on(t.snapshotId),
  ],
);
