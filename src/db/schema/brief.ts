import {
  bigint,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { evidenceRelationEnum, materialityEnum, offerproof } from "./_schema";
import { calculations, findings } from "./analysis";
import { engagements } from "./engagement";
import { sourcePassages } from "./evidence";
import { users } from "./identity";

export const briefStateEnum = offerproof.enum("brief_state", [
  "draft",
  "pending_review",
  "approved",
  "rejected",
  "published",
  "superseded",
]);

export const claimKindEnum = offerproof.enum("claim_kind", [
  "factual",
  "computed",
  "simulated",
  "recommendation",
]);

export const approvalDecisionEnum = offerproof.enum("approval_decision", [
  "approved",
  "rejected",
  "changes_requested",
]);

export const briefArtifactKindEnum = offerproof.enum("brief_artifact_kind", [
  "pdf",
  "html",
  "markdown",
  "email_html",
]);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const briefs = offerproof.table(
  "briefs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => engagements.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    state: briefStateEnum("state").notNull().default("draft"),
    /** Hash over every input that produced this brief. Regeneration is verifiable. */
    inputManifestSha256: text("input_manifest_sha256").notNull(),
    contractVersion: text("contract_version").notNull(),
    policyVersion: text("policy_version").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    publishedAt: ts("published_at"),
  },
  (t) => [
    unique("briefs_engagement_version_key").on(t.engagementId, t.version),
    index("briefs_engagement_idx").on(t.engagementId, t.state),
  ],
);

export const briefSections = offerproof.table(
  "brief_sections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    briefId: uuid("brief_id")
      .notNull()
      .references(() => briefs.id, { onDelete: "cascade" }),
    sectionKey: text("section_key").notNull(),
    sectionOrdinal: integer("section_ordinal").notNull(),
    title: text("title").notNull(),
    renderedText: text("rendered_text").notNull(),
    renderedTextSha256: text("rendered_text_sha256").notNull(),
  },
  (t) => [
    unique("brief_sections_brief_ordinal_key").on(t.briefId, t.sectionOrdinal),
    unique("brief_sections_brief_key_key").on(t.briefId, t.sectionKey),
  ],
);

/**
 * The sentence is the unit of accountability.
 *
 * `exactRenderedText` is stored, hashed, and cited. A `factual` claim with no
 * `claimEvidence` row, or a `computed` claim with no `claimCalculations` row,
 * is a publication blocker rather than a footnote.
 */
export const briefClaims = offerproof.table(
  "brief_claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    briefSectionId: uuid("brief_section_id")
      .notNull()
      .references(() => briefSections.id, { onDelete: "cascade" }),
    sentenceOrdinal: integer("sentence_ordinal").notNull(),
    exactRenderedText: text("exact_rendered_text").notNull(),
    renderedTextSha256: text("rendered_text_sha256").notNull(),
    claimKind: claimKindEnum("claim_kind").notNull(),
    materiality: materialityEnum("materiality").notNull().default("contextual"),
    sourceFindingId: uuid("source_finding_id").references(() => findings.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    unique("brief_claims_section_ordinal_key").on(t.briefSectionId, t.sentenceOrdinal),
    index("brief_claims_section_idx").on(t.briefSectionId),
  ],
);

export const claimEvidence = offerproof.table(
  "claim_evidence",
  {
    claimId: uuid("claim_id")
      .notNull()
      .references(() => briefClaims.id, { onDelete: "cascade" }),
    passageId: uuid("passage_id")
      .notNull()
      .references(() => sourcePassages.id, { onDelete: "restrict" }),
    relation: evidenceRelationEnum("relation").notNull().default("supports"),
    citationOrdinal: integer("citation_ordinal").notNull(),
    /** Hash of the quoted substring actually shown, which may be a slice of the passage. */
    quoteSha256: text("quote_sha256").notNull(),
  },
  (t) => [
    primaryKey({ name: "claim_evidence_pkey", columns: [t.claimId, t.passageId] }),
    index("claim_evidence_passage_idx").on(t.passageId),
  ],
);

export const claimCalculations = offerproof.table(
  "claim_calculations",
  {
    claimId: uuid("claim_id")
      .notNull()
      .references(() => briefClaims.id, { onDelete: "cascade" }),
    calculationId: uuid("calculation_id")
      .notNull()
      .references(() => calculations.id, { onDelete: "restrict" }),
    citationOrdinal: integer("citation_ordinal").notNull().default(0),
  },
  (t) => [
    primaryKey({ name: "claim_calculations_pkey", columns: [t.claimId, t.calculationId] }),
  ],
);

/**
 * `draftSha256` pins the approval to the exact bytes reviewed. Editing a brief
 * after approval invalidates the approval by hash mismatch, not by trust.
 */
export const briefApprovals = offerproof.table(
  "brief_approvals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    briefId: uuid("brief_id")
      .notNull()
      .references(() => briefs.id, { onDelete: "cascade" }),
    reviewerUserId: uuid("reviewer_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    decision: approvalDecisionEnum("decision").notNull(),
    draftSha256: text("draft_sha256").notNull(),
    note: text("note"),
    decidedAt: ts("decided_at").notNull().defaultNow(),
  },
  (t) => [index("brief_approvals_brief_idx").on(t.briefId, t.decidedAt)],
);

export const briefArtifacts = offerproof.table(
  "brief_artifacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    briefId: uuid("brief_id")
      .notNull()
      .references(() => briefs.id, { onDelete: "cascade" }),
    kind: briefArtifactKindEnum("kind").notNull(),
    blobKey: text("blob_key").notNull(),
    contentSha256: text("content_sha256").notNull(),
    byteLength: bigint("byte_length", { mode: "bigint" }).notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [unique("brief_artifacts_brief_kind_content_key").on(t.briefId, t.kind, t.contentSha256)],
);
