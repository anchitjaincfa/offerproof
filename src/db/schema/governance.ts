import {
  boolean,
  index,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { offerproof } from "./_schema";
import { engagements } from "./engagement";
import { users } from "./identity";

export const consentKindEnum = offerproof.enum("consent_kind", [
  "terms",
  "privacy",
  "benchmark_contribution",
  "marketing",
]);

export const dsrKindEnum = offerproof.enum("dsr_kind", [
  "access",
  "erasure",
  "rectification",
  "portability",
  "restriction",
]);

export const dsrStateEnum = offerproof.enum("dsr_state", [
  "received",
  "verifying",
  "in_progress",
  "completed",
  "rejected",
]);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/**
 * Consent is an event log, not a boolean on the user row. "Did this person
 * agree, to what text, on what date" must survive a policy rewrite, so the
 * hash of the exact text shown is stored alongside the decision.
 */
export const consents = offerproof.table(
  "consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    engagementId: uuid("engagement_id").references(() => engagements.id, { onDelete: "cascade" }),
    kind: consentKindEnum("kind").notNull(),
    granted: boolean("granted").notNull(),
    policyVersion: text("policy_version").notNull(),
    textSha256: text("text_sha256").notNull(),
    grantedAt: ts("granted_at").notNull().defaultNow(),
    revokedAt: ts("revoked_at"),
    requestIpDigest: text("request_ip_digest"),
  },
  (t) => [index("consents_user_kind_idx").on(t.userId, t.kind, t.grantedAt)],
);

export const dataSubjectRequests = offerproof.table(
  "data_subject_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: dsrKindEnum("kind").notNull(),
    state: dsrStateEnum("state").notNull().default("received"),
    requestedAt: ts("requested_at").notNull().defaultNow(),
    verifiedAt: ts("verified_at"),
    completedAt: ts("completed_at"),
    resultBlobKey: text("result_blob_key"),
    note: text("note"),
  },
  (t) => [index("data_subject_requests_user_idx").on(t.userId, t.state)],
);

/**
 * A demo case points at an engagement whose `dataClass` is `demo_fixture`.
 * Nothing here needs a "hide from benchmarks" flag: the composite FK on
 * benchmark_contributions already makes that impossible.
 */
export const demoCases = offerproof.table(
  "demo_cases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    engagementId: uuid("engagement_id").references(() => engagements.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description"),
    fixtureVersion: text("fixture_version").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    publishedAt: ts("published_at"),
  },
  (t) => [unique("demo_cases_slug_key").on(t.slug)],
);
