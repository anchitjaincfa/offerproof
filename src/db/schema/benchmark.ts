import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { dataClassEnum, offerproof } from "./_schema";
import { engagements } from "./engagement";
import { employers } from "./entities";
import { consents } from "./governance";
import { outcomes } from "./negotiation";

export const benchmarkReleaseStateEnum = offerproof.enum("benchmark_release_state", [
  "draft",
  "published",
  "withdrawn",
]);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/**
 * THE CONTAMINATION BARRIER.
 *
 * Three things act together, and all three are enforced by Postgres:
 *
 *   1. `data_class` defaults to 'customer'.
 *   2. CHECK (data_class = 'customer') — the column cannot hold anything else.
 *   3. A COMPOSITE FK (engagement_id, data_class) -> engagements(id, data_class).
 *
 * A demo engagement carries data_class 'demo_fixture'. To contribute it you
 * would need a row whose data_class is 'demo_fixture' (blocked by the CHECK)
 * or a row claiming that engagement is 'customer' (blocked by the FK, because
 * no such pair exists in `engagements`). There is no ordering of writes, no
 * forgotten WHERE clause, and no application bug that gets a fixture into the
 * benchmark corpus.
 *
 * Deliberately absent: any `is_demo` boolean and any `WHERE is_demo = false`
 * filter. Filters are forgotten; constraints are not.
 */
export const benchmarkContributions = offerproof.table(
  "benchmark_contributions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engagementId: uuid("engagement_id").notNull(),
    dataClass: dataClassEnum("data_class").notNull().default("customer"),
    outcomeId: uuid("outcome_id").references(() => outcomes.id, { onDelete: "set null" }),
    consentId: uuid("consent_id")
      .notNull()
      .references(() => consents.id, { onDelete: "restrict" }),
    employerId: uuid("employer_id").references(() => employers.id, { onDelete: "set null" }),
    roleFamily: text("role_family").notNull(),
    level: text("level"),
    geoCode: text("geo_code"),
    currency: text("currency").notNull().default("USD"),
    baseBeforeMicros: bigint("base_before_micros", { mode: "bigint" }).notNull(),
    baseAfterMicros: bigint("base_after_micros", { mode: "bigint" }).notNull(),
    totalRecurringBeforeMicros: bigint("total_recurring_before_micros", {
      mode: "bigint",
    }).notNull(),
    totalRecurringAfterMicros: bigint("total_recurring_after_micros", {
      mode: "bigint",
    }).notNull(),
    contributedAt: ts("contributed_at").notNull().defaultNow(),
  },
  (t) => [
    check("benchmark_contributions_customer_only", sql`${t.dataClass} = 'customer'`),
    foreignKey({
      name: "benchmark_contributions_engagement_data_class_fkey",
      columns: [t.engagementId, t.dataClass],
      foreignColumns: [engagements.id, engagements.dataClass],
    }).onDelete("cascade"),
    unique("benchmark_contributions_engagement_key").on(t.engagementId),
    index("benchmark_contributions_cell_idx").on(t.roleFamily, t.level, t.geoCode),
  ],
);

export const benchmarkReleases = offerproof.table(
  "benchmark_releases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    releaseKey: text("release_key").notNull(),
    state: benchmarkReleaseStateEnum("state").notNull().default("draft"),
    /** Cells below this n are suppressed rather than published. */
    minCellSize: integer("min_cell_size").notNull().default(5),
    methodVersion: text("method_version").notNull(),
    inputManifestSha256: text("input_manifest_sha256").notNull(),
    computedAt: ts("computed_at").notNull().defaultNow(),
    publishedAt: ts("published_at"),
  },
  (t) => [unique("benchmark_releases_key_key").on(t.releaseKey)],
);

export const benchmarkCells = offerproof.table(
  "benchmark_cells",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    releaseId: uuid("release_id")
      .notNull()
      .references(() => benchmarkReleases.id, { onDelete: "cascade" }),
    roleFamily: text("role_family").notNull(),
    level: text("level").notNull().default(""),
    geoCode: text("geo_code").notNull().default(""),
    n: integer("n").notNull(),
    currency: text("currency").notNull().default("USD"),
    p25Micros: bigint("p25_micros", { mode: "bigint" }).notNull(),
    p50Micros: bigint("p50_micros", { mode: "bigint" }).notNull(),
    p75Micros: bigint("p75_micros", { mode: "bigint" }).notNull(),
  },
  (t) => [
    unique("benchmark_cells_release_cell_key").on(
      t.releaseId,
      t.roleFamily,
      t.level,
      t.geoCode,
    ),
  ],
);
