import { pgSchema } from "drizzle-orm/pg-core";

/**
 * Everything lives in a dedicated Postgres schema. A shared Neon project must
 * never let this app's tables collide with another's, and a schema boundary is
 * the only version of that guarantee the database itself enforces.
 */
export const offerproof = pgSchema("offerproof");

/**
 * The single most important enum in the system.
 *
 * `dataClass` is not a flag you filter on — it is a key participant in a
 * composite foreign key. A demo engagement is `demo_fixture`, and the benchmark
 * contribution table's composite FK targets `(id, 'customer')`, so a demo row
 * has nothing to point at. Contamination is a referential-integrity error, not
 * a missing WHERE clause.
 */
export const dataClassEnum = offerproof.enum("data_class", [
  "customer",
  "demo_fixture",
  "internal_test",
]);

/** Shared by evidence rows, findings, and brief claims. */
export const provenanceClassEnum = offerproof.enum("provenance_class", [
  "public_real",
  "user_supplied",
  "simulated",
]);

export const materialityEnum = offerproof.enum("materiality", ["material", "contextual"]);

export const axisEnum = offerproof.enum("axis", [
  "A_recurring_cash",
  "B_one_time_cash",
  "C_equity",
]);

export const componentKindEnum = offerproof.enum("component_kind", [
  "base_salary",
  "target_bonus",
  "fixed_recurring_cash",
  "signing_bonus",
  "relocation",
  "guaranteed_first_year_bonus",
  "forfeited_comp_buyout",
  "equity_grant",
  "equity_refresh",
]);

export const policyNameEnum = offerproof.enum("policy_name", [
  "assertive",
  "balanced",
  "conservative",
]);

export const evidenceRelationEnum = offerproof.enum("evidence_relation", [
  "supports",
  "contradicts",
  "contextual",
]);
