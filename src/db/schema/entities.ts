import { index, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { offerproof } from "./_schema";

export const employerResolutionStatusEnum = offerproof.enum("employer_resolution_status", [
  "unresolved",
  "resolved",
  "ambiguous",
  "not_found",
]);

export const employerIdentifierKindEnum = offerproof.enum("employer_identifier_kind", [
  "domain",
  "cik",
  "lei",
  "ticker",
  "alias",
]);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/**
 * Entity resolution is explicit and auditable. "We could not resolve this
 * employer" is a first-class state, because silently guessing the wrong CIK
 * would attach one company's WARN filings to another company's offer.
 */
export const employers = offerproof.table(
  "employers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    canonicalName: text("canonical_name").notNull(),
    websiteDomain: text("website_domain"),
    cik: text("cik"),
    resolutionStatus: employerResolutionStatusEnum("resolution_status")
      .notNull()
      .default("unresolved"),
    resolvedAt: ts("resolved_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("employers_domain_idx").on(t.websiteDomain), index("employers_cik_idx").on(t.cik)],
);

export const employerIdentifiers = offerproof.table(
  "employer_identifiers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employerId: uuid("employer_id")
      .notNull()
      .references(() => employers.id, { onDelete: "cascade" }),
    kind: employerIdentifierKindEnum("kind").notNull(),
    value: text("value").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("employer_identifiers_kind_value_key").on(t.kind, t.value),
    index("employer_identifiers_employer_idx").on(t.employerId),
  ],
);
