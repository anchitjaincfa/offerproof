-- Offerproof initial migration.
--
-- Hand-written to match src/db/schema/*.ts exactly. Read the three load-bearing
-- pieces before changing anything:
--
--   1. benchmark_contributions: CHECK (data_class = 'customer') plus a COMPOSITE
--      FK to engagements(id, data_class). Demo data cannot enter the benchmark
--      corpus. There is no is_demo flag and no WHERE filter anywhere.
--   2. outcome_components: composite FK to outcomes(id, engagement_id), so a
--      component cannot be attached across engagements.
--   3. audit_events: append-only. See the REVOKE note at the bottom.
--
-- Money is ALWAYS bigint microunits. There is no numeric, real, or double
-- precision column in this file, and adding one is a review failure.

CREATE SCHEMA IF NOT EXISTS "offerproof";

--------------------------------------------------------------------------------
-- Enums
--------------------------------------------------------------------------------

CREATE TYPE "offerproof"."data_class" AS ENUM ('customer', 'demo_fixture', 'internal_test');
CREATE TYPE "offerproof"."provenance_class" AS ENUM ('public_real', 'user_supplied', 'simulated');
CREATE TYPE "offerproof"."materiality" AS ENUM ('material', 'contextual');
CREATE TYPE "offerproof"."axis" AS ENUM ('A_recurring_cash', 'B_one_time_cash', 'C_equity');
CREATE TYPE "offerproof"."component_kind" AS ENUM ('base_salary', 'target_bonus', 'fixed_recurring_cash', 'signing_bonus', 'relocation', 'guaranteed_first_year_bonus', 'forfeited_comp_buyout', 'equity_grant', 'equity_refresh');
CREATE TYPE "offerproof"."policy_name" AS ENUM ('assertive', 'balanced', 'conservative');
CREATE TYPE "offerproof"."evidence_relation" AS ENUM ('supports', 'contradicts', 'contextual');

CREATE TYPE "offerproof"."user_status" AS ENUM ('active', 'suspended', 'deleted');
CREATE TYPE "offerproof"."magic_link_purpose" AS ENUM ('login', 'operator_login', 'email_change');
CREATE TYPE "offerproof"."operator_role" AS ENUM ('reviewer', 'admin');

CREATE TYPE "offerproof"."employer_resolution_status" AS ENUM ('unresolved', 'resolved', 'ambiguous', 'not_found');
CREATE TYPE "offerproof"."employer_identifier_kind" AS ENUM ('domain', 'cik', 'lei', 'ticker', 'alias');

CREATE TYPE "offerproof"."source_kind" AS ENUM ('sec_edgar', 'state_warn', 'bls_oews', 'dol_disclosure', 'careeronestop', 'gdelt', 'user_document', 'internal_ledger');
CREATE TYPE "offerproof"."freshness_state" AS ENUM ('fresh', 'stale', 'expired', 'unknown');

CREATE TYPE "offerproof"."engagement_state" AS ENUM ('intake', 'parsing', 'review', 'research', 'drafting', 'approval', 'delivered', 'negotiating', 'closed', 'abandoned');
CREATE TYPE "offerproof"."document_kind" AS ENUM ('offer_letter', 'equity_agreement', 'handbook', 'email_thread', 'other');
CREATE TYPE "offerproof"."malware_scan_state" AS ENUM ('pending', 'clean', 'infected', 'skipped', 'error');

CREATE TYPE "offerproof"."work_mode" AS ENUM ('onsite', 'hybrid', 'remote', 'unknown');
CREATE TYPE "offerproof"."offer_revision_source" AS ENUM ('parser', 'user_correction', 'operator_correction');
CREATE TYPE "offerproof"."offer_field_origin" AS ENUM ('parser', 'user', 'default');
CREATE TYPE "offerproof"."recurrence" AS ENUM ('annual', 'one_time');

CREATE TYPE "offerproof"."job_state" AS ENUM ('pending', 'running', 'succeeded', 'failed', 'dead', 'cancelled');
CREATE TYPE "offerproof"."step_state" AS ENUM ('pending', 'ready', 'running', 'succeeded', 'no_data', 'failed', 'dead', 'skipped', 'cancelled');
CREATE TYPE "offerproof"."dependency_kind" AS ENUM ('required', 'optional');
CREATE TYPE "offerproof"."outbox_kind" AS ENUM ('email', 'billing', 'delivery', 'webhook');
CREATE TYPE "offerproof"."outbox_state" AS ENUM ('pending', 'sending', 'sent', 'dead');
CREATE TYPE "offerproof"."usage_kind" AS ENUM ('model_tokens', 'source_fetch', 'document_page', 'email_send');
CREATE TYPE "offerproof"."step_event_kind" AS ENUM ('claimed', 'lease_extended', 'lease_lost', 'succeeded', 'no_data', 'failed', 'retry_scheduled', 'dead_lettered', 'cancelled');

CREATE TYPE "offerproof"."finding_kind" AS ENUM ('layoff_event', 'warn_filing', 'restructuring_charge', 'going_concern', 'leadership_change', 'funding_event', 'comp_datapoint', 'contract_clause', 'equity_term', 'leverage_signal');
CREATE TYPE "offerproof"."severity" AS ENUM ('critical', 'high', 'medium', 'low', 'good');

CREATE TYPE "offerproof"."brief_state" AS ENUM ('draft', 'pending_review', 'approved', 'rejected', 'published', 'superseded');
CREATE TYPE "offerproof"."claim_kind" AS ENUM ('factual', 'computed', 'simulated', 'recommendation');
CREATE TYPE "offerproof"."approval_decision" AS ENUM ('approved', 'rejected', 'changes_requested');
CREATE TYPE "offerproof"."brief_artifact_kind" AS ENUM ('pdf', 'html', 'markdown', 'email_html');

CREATE TYPE "offerproof"."counteroffer_state" AS ENUM ('draft', 'sent', 'responded', 'withdrawn');
CREATE TYPE "offerproof"."verdict" AS ENUM ('accept', 'counter', 'counter_hard', 'walk');
CREATE TYPE "offerproof"."negotiation_event_kind" AS ENUM ('sent', 'employer_response', 'user_note', 'call_logged', 'deadline_extended');
CREATE TYPE "offerproof"."outcome_state" AS ENUM ('accepted', 'declined', 'rescinded', 'expired', 'unknown');
CREATE TYPE "offerproof"."verification_level" AS ENUM ('self_reported', 'document_supported', 'operator_verified');

CREATE TYPE "offerproof"."benchmark_release_state" AS ENUM ('draft', 'published', 'withdrawn');

CREATE TYPE "offerproof"."consent_kind" AS ENUM ('terms', 'privacy', 'benchmark_contribution', 'marketing');
CREATE TYPE "offerproof"."dsr_kind" AS ENUM ('access', 'erasure', 'rectification', 'portability', 'restriction');
CREATE TYPE "offerproof"."dsr_state" AS ENUM ('received', 'verifying', 'in_progress', 'completed', 'rejected');

CREATE TYPE "offerproof"."audit_action" AS ENUM ('login_requested', 'login_succeeded', 'login_failed', 'logout', 'session_rotated', 'grant_granted', 'grant_revoked', 'engagement_created', 'document_uploaded', 'offer_corrected', 'brief_approved', 'brief_rejected', 'brief_published', 'counteroffer_sent', 'outcome_recorded', 'consent_changed', 'dsr_received', 'dsr_completed');

--------------------------------------------------------------------------------
-- Identity
--------------------------------------------------------------------------------

CREATE TABLE "offerproof"."users" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "email_normalized" text NOT NULL,
  "status" "offerproof"."user_status" DEFAULT 'active' NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "deleted_at" timestamptz,
  CONSTRAINT "users_email_normalized_key" UNIQUE ("email_normalized")
);

-- The raw token is never stored. token_digest is HMAC-SHA256(MAGIC_LINK_PEPPER, token).
CREATE TABLE "offerproof"."magic_link_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "email_normalized" text NOT NULL,
  "user_id" uuid,
  "token_digest" text NOT NULL,
  "purpose" "offerproof"."magic_link_purpose" DEFAULT 'login' NOT NULL,
  "redirect_path" text,
  "requested_at" timestamptz DEFAULT now() NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "consumed_at" timestamptz,
  "request_ip_digest" text,
  CONSTRAINT "magic_link_tokens_token_digest_key" UNIQUE ("token_digest"),
  CONSTRAINT "magic_link_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "offerproof"."users"("id") ON DELETE cascade
);
CREATE INDEX "magic_link_tokens_email_idx" ON "offerproof"."magic_link_tokens" ("email_normalized", "requested_at");
CREATE INDEX "magic_link_tokens_expiry_idx" ON "offerproof"."magic_link_tokens" ("expires_at");

CREATE TABLE "offerproof"."sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "token_digest" text NOT NULL,
  "csrf_digest" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "authenticated_at" timestamptz DEFAULT now() NOT NULL,
  "last_seen_at" timestamptz DEFAULT now() NOT NULL,
  "idle_expires_at" timestamptz NOT NULL,
  "absolute_expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "rotated_from_session_id" uuid,
  CONSTRAINT "sessions_token_digest_key" UNIQUE ("token_digest"),
  CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "offerproof"."users"("id") ON DELETE cascade,
  CONSTRAINT "sessions_rotated_from_session_id_fkey" FOREIGN KEY ("rotated_from_session_id") REFERENCES "offerproof"."sessions"("id") ON DELETE set null
);
CREATE INDEX "sessions_user_idx" ON "offerproof"."sessions" ("user_id", "revoked_at");
CREATE INDEX "sessions_absolute_expiry_idx" ON "offerproof"."sessions" ("absolute_expires_at");

-- Read live on EVERY operator request. Never denormalized onto the session.
CREATE TABLE "offerproof"."operator_grants" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "role" "offerproof"."operator_role" NOT NULL,
  "granted_by_user_id" uuid,
  "granted_at" timestamptz DEFAULT now() NOT NULL,
  "revoked_at" timestamptz,
  CONSTRAINT "operator_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "offerproof"."users"("id") ON DELETE cascade,
  CONSTRAINT "operator_grants_granted_by_user_id_fkey" FOREIGN KEY ("granted_by_user_id") REFERENCES "offerproof"."users"("id")
);
CREATE INDEX "operator_grants_user_idx" ON "offerproof"."operator_grants" ("user_id", "role", "revoked_at");

CREATE TABLE "offerproof"."rate_limit_buckets" (
  "namespace" text NOT NULL,
  "key_digest" text NOT NULL,
  "window_start" timestamptz NOT NULL,
  "count" integer DEFAULT 0 NOT NULL,
  "expires_at" timestamptz NOT NULL,
  CONSTRAINT "rate_limit_buckets_pkey" PRIMARY KEY ("namespace", "key_digest", "window_start")
);
CREATE INDEX "rate_limit_buckets_expiry_idx" ON "offerproof"."rate_limit_buckets" ("expires_at");

--------------------------------------------------------------------------------
-- Entities
--------------------------------------------------------------------------------

CREATE TABLE "offerproof"."employers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "canonical_name" text NOT NULL,
  "website_domain" text,
  "cik" text,
  "resolution_status" "offerproof"."employer_resolution_status" DEFAULT 'unresolved' NOT NULL,
  "resolved_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
CREATE INDEX "employers_domain_idx" ON "offerproof"."employers" ("website_domain");
CREATE INDEX "employers_cik_idx" ON "offerproof"."employers" ("cik");

CREATE TABLE "offerproof"."employer_identifiers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "employer_id" uuid NOT NULL,
  "kind" "offerproof"."employer_identifier_kind" NOT NULL,
  "value" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "employer_identifiers_kind_value_key" UNIQUE ("kind", "value"),
  CONSTRAINT "employer_identifiers_employer_id_fkey" FOREIGN KEY ("employer_id") REFERENCES "offerproof"."employers"("id") ON DELETE cascade
);
CREATE INDEX "employer_identifiers_employer_idx" ON "offerproof"."employer_identifiers" ("employer_id");

--------------------------------------------------------------------------------
-- Evidence. Every table below is IMMUTABLE by convention: a corrected fetch
-- inserts a new snapshot, it never updates an old one.
--------------------------------------------------------------------------------

CREATE TABLE "offerproof"."sources" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "key" text NOT NULL,
  "kind" "offerproof"."source_kind" NOT NULL,
  "canonical_uri" text NOT NULL,
  "publisher" text NOT NULL,
  "provenance_class" "offerproof"."provenance_class" NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "sources_key_key" UNIQUE ("key")
);

CREATE TABLE "offerproof"."source_snapshots" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "source_id" uuid NOT NULL,
  "fetched_at" timestamptz DEFAULT now() NOT NULL,
  "published_at" timestamptz,
  "http_status" integer,
  "content_sha256" text NOT NULL,
  "byte_length" bigint,
  "blob_key" text,
  "provenance_class" "offerproof"."provenance_class" NOT NULL,
  "freshness_state" "offerproof"."freshness_state" DEFAULT 'unknown' NOT NULL,
  "reviewed_at" timestamptz,
  "reviewed_by_user_id" uuid,
  "retrieval_meta_json" jsonb,
  CONSTRAINT "source_snapshots_source_content_key" UNIQUE ("source_id", "content_sha256"),
  CONSTRAINT "source_snapshots_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "offerproof"."sources"("id") ON DELETE restrict,
  CONSTRAINT "source_snapshots_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "offerproof"."users"("id")
);
CREATE INDEX "source_snapshots_source_fetched_idx" ON "offerproof"."source_snapshots" ("source_id", "fetched_at");

CREATE TABLE "offerproof"."source_passages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "snapshot_id" uuid NOT NULL,
  "passage_ordinal" integer NOT NULL,
  "exact_text" text NOT NULL,
  "exact_text_sha256" text NOT NULL,
  "locator_json" jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "source_passages_snapshot_ordinal_key" UNIQUE ("snapshot_id", "passage_ordinal"),
  CONSTRAINT "source_passages_snapshot_id_fkey" FOREIGN KEY ("snapshot_id") REFERENCES "offerproof"."source_snapshots"("id") ON DELETE restrict
);
CREATE INDEX "source_passages_snapshot_idx" ON "offerproof"."source_passages" ("snapshot_id");

CREATE TABLE "offerproof"."comp_datapoints" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "snapshot_id" uuid NOT NULL,
  "passage_id" uuid,
  "role_family" text NOT NULL,
  "level" text,
  "geo_code" text,
  "currency" text DEFAULT 'USD' NOT NULL,
  "p25_micros" bigint,
  "p50_micros" bigint,
  "p75_micros" bigint,
  "sample_size" integer,
  "effective_date" date,
  "mapping_confidence_bps" integer DEFAULT 0 NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "comp_datapoints_snapshot_id_fkey" FOREIGN KEY ("snapshot_id") REFERENCES "offerproof"."source_snapshots"("id") ON DELETE restrict,
  CONSTRAINT "comp_datapoints_passage_id_fkey" FOREIGN KEY ("passage_id") REFERENCES "offerproof"."source_passages"("id") ON DELETE set null
);
CREATE INDEX "comp_datapoints_lookup_idx" ON "offerproof"."comp_datapoints" ("role_family", "level", "geo_code");
CREATE INDEX "comp_datapoints_snapshot_idx" ON "offerproof"."comp_datapoints" ("snapshot_id");

--------------------------------------------------------------------------------
-- Engagement
--------------------------------------------------------------------------------

-- engagements_id_data_class_key is redundant as uniqueness (id is already the
-- PK) and exists ONLY so benchmark_contributions can hang a composite FK off
-- (id, data_class). Do not "clean it up".
CREATE TABLE "offerproof"."engagements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "employer_id" uuid,
  "data_class" "offerproof"."data_class" DEFAULT 'customer' NOT NULL,
  "state" "offerproof"."engagement_state" DEFAULT 'intake' NOT NULL,
  "deadline_at" timestamptz,
  "contract_version" text NOT NULL,
  "policy_version" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "closed_at" timestamptz,
  CONSTRAINT "engagements_id_data_class_key" UNIQUE ("id", "data_class"),
  CONSTRAINT "engagements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "offerproof"."users"("id") ON DELETE restrict,
  CONSTRAINT "engagements_employer_id_fkey" FOREIGN KEY ("employer_id") REFERENCES "offerproof"."employers"("id") ON DELETE set null
);
CREATE INDEX "engagements_user_idx" ON "offerproof"."engagements" ("user_id", "created_at");
CREATE INDEX "engagements_state_idx" ON "offerproof"."engagements" ("state", "deadline_at");

CREATE TABLE "offerproof"."engagement_preferences" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid NOT NULL,
  "currency" text DEFAULT 'USD' NOT NULL,
  "target_recurring_micros" bigint,
  "minimum_recurring_micros" bigint,
  "target_one_time_micros" bigint,
  "allow_substitution" boolean DEFAULT false NOT NULL,
  "authorize_stretch" boolean DEFAULT false NOT NULL,
  "bridge_years" integer DEFAULT 4 NOT NULL,
  "risk_posture" "offerproof"."policy_name" DEFAULT 'balanced' NOT NULL,
  "component_priority_json" jsonb,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "engagement_preferences_engagement_key" UNIQUE ("engagement_id"),
  CONSTRAINT "engagement_preferences_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE cascade
);

CREATE TABLE "offerproof"."documents" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid NOT NULL,
  "kind" "offerproof"."document_kind" DEFAULT 'offer_letter' NOT NULL,
  "blob_key" text NOT NULL,
  "content_sha256" text NOT NULL,
  "media_type" text NOT NULL,
  "byte_length" bigint NOT NULL,
  "page_count" integer,
  "malware_scan_state" "offerproof"."malware_scan_state" DEFAULT 'pending' NOT NULL,
  "uploaded_at" timestamptz DEFAULT now() NOT NULL,
  "deleted_at" timestamptz,
  CONSTRAINT "documents_engagement_content_key" UNIQUE ("engagement_id", "content_sha256"),
  CONSTRAINT "documents_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE cascade
);
CREATE INDEX "documents_engagement_idx" ON "offerproof"."documents" ("engagement_id");

--------------------------------------------------------------------------------
-- Offer
--------------------------------------------------------------------------------

CREATE TABLE "offerproof"."offers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid NOT NULL,
  "employer_id" uuid,
  "document_id" uuid,
  "employer_name" text NOT NULL,
  "role_title" text NOT NULL,
  "level" text,
  "location_label" text,
  "work_mode" "offerproof"."work_mode" DEFAULT 'unknown' NOT NULL,
  "currency" text DEFAULT 'USD' NOT NULL,
  "start_date" date,
  "jurisdiction" text,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "offers_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE cascade,
  CONSTRAINT "offers_employer_id_fkey" FOREIGN KEY ("employer_id") REFERENCES "offerproof"."employers"("id") ON DELETE set null,
  CONSTRAINT "offers_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "offerproof"."documents"("id") ON DELETE set null
);
CREATE INDEX "offers_engagement_idx" ON "offerproof"."offers" ("engagement_id");

CREATE TABLE "offerproof"."offer_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "offer_id" uuid NOT NULL,
  "revision_number" integer NOT NULL,
  "source" "offerproof"."offer_revision_source" NOT NULL,
  "created_by_user_id" uuid,
  "contract_version" text NOT NULL,
  "parsed_json" jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "offer_revisions_offer_number_key" UNIQUE ("offer_id", "revision_number"),
  CONSTRAINT "offer_revisions_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offerproof"."offers"("id") ON DELETE cascade,
  CONSTRAINT "offer_revisions_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "offerproof"."users"("id")
);
CREATE INDEX "offer_revisions_offer_idx" ON "offerproof"."offer_revisions" ("offer_id", "revision_number");

CREATE TABLE "offerproof"."offer_components" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "offer_revision_id" uuid NOT NULL,
  "ordinal" integer DEFAULT 0 NOT NULL,
  "kind" "offerproof"."component_kind" NOT NULL,
  "axis" "offerproof"."axis" NOT NULL,
  "recurrence" "offerproof"."recurrence" NOT NULL,
  "amount_micros" bigint,
  "currency" text DEFAULT 'USD' NOT NULL,
  "percent_of_base_bps" integer,
  "notes" text,
  CONSTRAINT "offer_components_revision_kind_ordinal_key" UNIQUE ("offer_revision_id", "kind", "ordinal"),
  CONSTRAINT "offer_components_offer_revision_id_fkey" FOREIGN KEY ("offer_revision_id") REFERENCES "offerproof"."offer_revisions"("id") ON DELETE cascade
);
CREATE INDEX "offer_components_revision_idx" ON "offerproof"."offer_components" ("offer_revision_id");

CREATE TABLE "offerproof"."offer_fields" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "offer_revision_id" uuid NOT NULL,
  "field_path" text NOT NULL,
  "value_json" jsonb,
  "origin" "offerproof"."offer_field_origin" NOT NULL,
  "source_passage_id" uuid,
  "confidence_bps" integer,
  "corrected_by_user_id" uuid,
  "corrected_at" timestamptz,
  CONSTRAINT "offer_fields_revision_path_key" UNIQUE ("offer_revision_id", "field_path"),
  CONSTRAINT "offer_fields_offer_revision_id_fkey" FOREIGN KEY ("offer_revision_id") REFERENCES "offerproof"."offer_revisions"("id") ON DELETE cascade,
  CONSTRAINT "offer_fields_source_passage_id_fkey" FOREIGN KEY ("source_passage_id") REFERENCES "offerproof"."source_passages"("id") ON DELETE set null,
  CONSTRAINT "offer_fields_corrected_by_user_id_fkey" FOREIGN KEY ("corrected_by_user_id") REFERENCES "offerproof"."users"("id")
);
CREATE INDEX "offer_fields_revision_idx" ON "offerproof"."offer_fields" ("offer_revision_id");

--------------------------------------------------------------------------------
-- Jobs
--------------------------------------------------------------------------------

CREATE TABLE "offerproof"."research_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid NOT NULL,
  "state" "offerproof"."job_state" DEFAULT 'pending' NOT NULL,
  "dag_version" text NOT NULL,
  "attempt" integer DEFAULT 0 NOT NULL,
  "idempotency_key" text NOT NULL,
  "lease_token" text,
  "lease_until" timestamptz,
  "started_at" timestamptz,
  "finished_at" timestamptz,
  "error_json" jsonb,
  "cancelled_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "research_jobs_idempotency_key" UNIQUE ("idempotency_key"),
  CONSTRAINT "research_jobs_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE cascade
);
CREATE INDEX "research_jobs_claim_idx" ON "offerproof"."research_jobs" ("state", "created_at");
CREATE INDEX "research_jobs_engagement_idx" ON "offerproof"."research_jobs" ("engagement_id");

-- research_steps_idempotency_key IS the idempotency contract:
-- (job, agent, input hash, step version) can exist exactly once.
CREATE TABLE "offerproof"."research_steps" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "job_id" uuid NOT NULL,
  "agent_key" text NOT NULL,
  "state" "offerproof"."step_state" DEFAULT 'pending' NOT NULL,
  "step_version" text NOT NULL,
  "input_hash" text NOT NULL,
  "input_json" jsonb,
  "output_json" jsonb,
  "attempt" integer DEFAULT 0 NOT NULL,
  "max_attempts" integer DEFAULT 5 NOT NULL,
  "lease_token" text,
  "worker_id" text,
  "lease_until" timestamptz,
  "available_at" timestamptz DEFAULT now() NOT NULL,
  "started_at" timestamptz,
  "finished_at" timestamptz,
  "error_json" jsonb,
  CONSTRAINT "research_steps_idempotency_key" UNIQUE ("job_id", "agent_key", "input_hash", "step_version"),
  CONSTRAINT "research_steps_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "offerproof"."research_jobs"("id") ON DELETE cascade
);
CREATE INDEX "research_steps_claim_idx" ON "offerproof"."research_steps" ("state", "available_at");
CREATE INDEX "research_steps_job_idx" ON "offerproof"."research_steps" ("job_id", "state");
CREATE INDEX "research_steps_lease_idx" ON "offerproof"."research_steps" ("lease_until");

CREATE TABLE "offerproof"."research_step_dependencies" (
  "step_id" uuid NOT NULL,
  "depends_on_step_id" uuid NOT NULL,
  "dependency_kind" "offerproof"."dependency_kind" DEFAULT 'required' NOT NULL,
  CONSTRAINT "research_step_dependencies_pkey" PRIMARY KEY ("step_id", "depends_on_step_id"),
  CONSTRAINT "research_step_dependencies_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "offerproof"."research_steps"("id") ON DELETE cascade,
  CONSTRAINT "research_step_dependencies_depends_on_step_id_fkey" FOREIGN KEY ("depends_on_step_id") REFERENCES "offerproof"."research_steps"("id") ON DELETE cascade
);
CREATE INDEX "research_step_dependencies_reverse_idx" ON "offerproof"."research_step_dependencies" ("depends_on_step_id");

-- prompt_redacted_json passes through src/lib/redact before it is written.
CREATE TABLE "offerproof"."agent_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "step_id" uuid NOT NULL,
  "attempt" integer NOT NULL,
  "correlation_id" text NOT NULL,
  "provider" text,
  "model" text,
  "model_revision" text,
  "contract_version" text NOT NULL,
  "prompt_version" text NOT NULL,
  "policy_version" text NOT NULL,
  "input_hash" text NOT NULL,
  "output_hash" text,
  "prompt_redacted_json" jsonb,
  "output_json" jsonb,
  "started_at" timestamptz DEFAULT now() NOT NULL,
  "completed_at" timestamptz,
  "input_tokens" integer,
  "output_tokens" integer,
  "cached_input_tokens" integer,
  "cost_microunits" bigint,
  "finish_reason" text,
  "sanitized_error_json" jsonb,
  CONSTRAINT "agent_runs_step_attempt_key" UNIQUE ("step_id", "attempt"),
  CONSTRAINT "agent_runs_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "offerproof"."research_steps"("id") ON DELETE cascade
);
CREATE INDEX "agent_runs_step_idx" ON "offerproof"."agent_runs" ("step_id");

-- Append-only lease forensics.
CREATE TABLE "offerproof"."step_events" (
  "seq" bigserial PRIMARY KEY NOT NULL,
  "step_id" uuid NOT NULL,
  "job_id" uuid,
  "kind" "offerproof"."step_event_kind" NOT NULL,
  "attempt" integer,
  "worker_id" text,
  "lease_token" text,
  "detail_json" jsonb,
  "occurred_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "step_events_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "offerproof"."research_steps"("id") ON DELETE cascade,
  CONSTRAINT "step_events_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "offerproof"."research_jobs"("id") ON DELETE cascade
);
CREATE INDEX "step_events_step_idx" ON "offerproof"."step_events" ("step_id", "seq");

CREATE TABLE "offerproof"."usage_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid,
  "job_id" uuid,
  "step_id" uuid,
  "agent_run_id" uuid,
  "kind" "offerproof"."usage_kind" NOT NULL,
  "quantity" bigint DEFAULT 0 NOT NULL,
  "cost_microunits" bigint DEFAULT 0 NOT NULL,
  "dedupe_key" text NOT NULL,
  "occurred_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "usage_events_dedupe_key" UNIQUE ("dedupe_key"),
  CONSTRAINT "usage_events_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE set null,
  CONSTRAINT "usage_events_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "offerproof"."research_jobs"("id") ON DELETE set null,
  CONSTRAINT "usage_events_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "offerproof"."research_steps"("id") ON DELETE set null,
  CONSTRAINT "usage_events_agent_run_id_fkey" FOREIGN KEY ("agent_run_id") REFERENCES "offerproof"."agent_runs"("id") ON DELETE set null
);
CREATE INDEX "usage_events_engagement_idx" ON "offerproof"."usage_events" ("engagement_id", "occurred_at");

-- The transactional outbox. Every email, charge, and delivery lands here first.
-- dedupe_key turns at-least-once step execution into exactly-once side effects.
CREATE TABLE "offerproof"."outbox_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid,
  "kind" "offerproof"."outbox_kind" NOT NULL,
  "dedupe_key" text NOT NULL,
  "payload_json" jsonb NOT NULL,
  "state" "offerproof"."outbox_state" DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "max_attempts" integer DEFAULT 8 NOT NULL,
  "available_at" timestamptz DEFAULT now() NOT NULL,
  "lease_token" text,
  "lease_until" timestamptz,
  "sent_at" timestamptz,
  "dead_at" timestamptz,
  "error_json" jsonb,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "outbox_messages_dedupe_key" UNIQUE ("dedupe_key"),
  CONSTRAINT "outbox_messages_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE set null
);
CREATE INDEX "outbox_messages_claim_idx" ON "offerproof"."outbox_messages" ("state", "available_at");

--------------------------------------------------------------------------------
-- Analysis
--------------------------------------------------------------------------------

CREATE TABLE "offerproof"."findings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid NOT NULL,
  "job_id" uuid,
  "step_id" uuid,
  "key" text NOT NULL,
  "agent_key" text NOT NULL,
  "kind" "offerproof"."finding_kind" NOT NULL,
  "severity" "offerproof"."severity" NOT NULL,
  "title" text NOT NULL,
  "statement" text NOT NULL,
  "confidence_bps" integer DEFAULT 0 NOT NULL,
  "materiality" "offerproof"."materiality" NOT NULL,
  "provenance_class" "offerproof"."provenance_class" NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "findings_engagement_key_key" UNIQUE ("engagement_id", "key"),
  CONSTRAINT "findings_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE cascade,
  CONSTRAINT "findings_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "offerproof"."research_jobs"("id") ON DELETE set null,
  CONSTRAINT "findings_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "offerproof"."research_steps"("id") ON DELETE set null
);
CREATE INDEX "findings_engagement_idx" ON "offerproof"."findings" ("engagement_id", "severity");

CREATE TABLE "offerproof"."finding_evidence" (
  "finding_id" uuid NOT NULL,
  "passage_id" uuid NOT NULL,
  "relation" "offerproof"."evidence_relation" DEFAULT 'supports' NOT NULL,
  "ordinal" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "finding_evidence_pkey" PRIMARY KEY ("finding_id", "passage_id"),
  CONSTRAINT "finding_evidence_finding_id_fkey" FOREIGN KEY ("finding_id") REFERENCES "offerproof"."findings"("id") ON DELETE cascade,
  CONSTRAINT "finding_evidence_passage_id_fkey" FOREIGN KEY ("passage_id") REFERENCES "offerproof"."source_passages"("id") ON DELETE restrict
);
CREATE INDEX "finding_evidence_passage_idx" ON "offerproof"."finding_evidence" ("passage_id");

CREATE TABLE "offerproof"."calculations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid NOT NULL,
  "engine_key" text NOT NULL,
  "engine_version" text NOT NULL,
  "input_json" jsonb NOT NULL,
  "input_sha256" text NOT NULL,
  "output_json" jsonb NOT NULL,
  "output_sha256" text NOT NULL,
  "computed_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "calculations_engagement_engine_input_key" UNIQUE ("engagement_id", "engine_key", "engine_version", "input_sha256"),
  CONSTRAINT "calculations_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE cascade
);
CREATE INDEX "calculations_engagement_idx" ON "offerproof"."calculations" ("engagement_id");

--------------------------------------------------------------------------------
-- Brief
--------------------------------------------------------------------------------

CREATE TABLE "offerproof"."briefs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid NOT NULL,
  "version" integer NOT NULL,
  "state" "offerproof"."brief_state" DEFAULT 'draft' NOT NULL,
  "input_manifest_sha256" text NOT NULL,
  "contract_version" text NOT NULL,
  "policy_version" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "published_at" timestamptz,
  CONSTRAINT "briefs_engagement_version_key" UNIQUE ("engagement_id", "version"),
  CONSTRAINT "briefs_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE cascade
);
CREATE INDEX "briefs_engagement_idx" ON "offerproof"."briefs" ("engagement_id", "state");

CREATE TABLE "offerproof"."brief_sections" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "brief_id" uuid NOT NULL,
  "section_key" text NOT NULL,
  "section_ordinal" integer NOT NULL,
  "title" text NOT NULL,
  "rendered_text" text NOT NULL,
  "rendered_text_sha256" text NOT NULL,
  CONSTRAINT "brief_sections_brief_ordinal_key" UNIQUE ("brief_id", "section_ordinal"),
  CONSTRAINT "brief_sections_brief_key_key" UNIQUE ("brief_id", "section_key"),
  CONSTRAINT "brief_sections_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "offerproof"."briefs"("id") ON DELETE cascade
);

-- One row per SENTENCE. A factual claim with no claim_evidence row does not ship.
CREATE TABLE "offerproof"."brief_claims" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "brief_section_id" uuid NOT NULL,
  "sentence_ordinal" integer NOT NULL,
  "exact_rendered_text" text NOT NULL,
  "rendered_text_sha256" text NOT NULL,
  "claim_kind" "offerproof"."claim_kind" NOT NULL,
  "materiality" "offerproof"."materiality" DEFAULT 'contextual' NOT NULL,
  "source_finding_id" uuid,
  CONSTRAINT "brief_claims_section_ordinal_key" UNIQUE ("brief_section_id", "sentence_ordinal"),
  CONSTRAINT "brief_claims_brief_section_id_fkey" FOREIGN KEY ("brief_section_id") REFERENCES "offerproof"."brief_sections"("id") ON DELETE cascade,
  CONSTRAINT "brief_claims_source_finding_id_fkey" FOREIGN KEY ("source_finding_id") REFERENCES "offerproof"."findings"("id") ON DELETE set null
);
CREATE INDEX "brief_claims_section_idx" ON "offerproof"."brief_claims" ("brief_section_id");

CREATE TABLE "offerproof"."claim_evidence" (
  "claim_id" uuid NOT NULL,
  "passage_id" uuid NOT NULL,
  "relation" "offerproof"."evidence_relation" DEFAULT 'supports' NOT NULL,
  "citation_ordinal" integer NOT NULL,
  "quote_sha256" text NOT NULL,
  CONSTRAINT "claim_evidence_pkey" PRIMARY KEY ("claim_id", "passage_id"),
  CONSTRAINT "claim_evidence_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "offerproof"."brief_claims"("id") ON DELETE cascade,
  CONSTRAINT "claim_evidence_passage_id_fkey" FOREIGN KEY ("passage_id") REFERENCES "offerproof"."source_passages"("id") ON DELETE restrict
);
CREATE INDEX "claim_evidence_passage_idx" ON "offerproof"."claim_evidence" ("passage_id");

CREATE TABLE "offerproof"."claim_calculations" (
  "claim_id" uuid NOT NULL,
  "calculation_id" uuid NOT NULL,
  "citation_ordinal" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "claim_calculations_pkey" PRIMARY KEY ("claim_id", "calculation_id"),
  CONSTRAINT "claim_calculations_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "offerproof"."brief_claims"("id") ON DELETE cascade,
  CONSTRAINT "claim_calculations_calculation_id_fkey" FOREIGN KEY ("calculation_id") REFERENCES "offerproof"."calculations"("id") ON DELETE restrict
);

-- draft_sha256 pins the approval to the exact bytes reviewed.
CREATE TABLE "offerproof"."brief_approvals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "brief_id" uuid NOT NULL,
  "reviewer_user_id" uuid NOT NULL,
  "decision" "offerproof"."approval_decision" NOT NULL,
  "draft_sha256" text NOT NULL,
  "note" text,
  "decided_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "brief_approvals_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "offerproof"."briefs"("id") ON DELETE cascade,
  CONSTRAINT "brief_approvals_reviewer_user_id_fkey" FOREIGN KEY ("reviewer_user_id") REFERENCES "offerproof"."users"("id") ON DELETE restrict
);
CREATE INDEX "brief_approvals_brief_idx" ON "offerproof"."brief_approvals" ("brief_id", "decided_at");

CREATE TABLE "offerproof"."brief_artifacts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "brief_id" uuid NOT NULL,
  "kind" "offerproof"."brief_artifact_kind" NOT NULL,
  "blob_key" text NOT NULL,
  "content_sha256" text NOT NULL,
  "byte_length" bigint NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "brief_artifacts_brief_kind_content_key" UNIQUE ("brief_id", "kind", "content_sha256"),
  CONSTRAINT "brief_artifacts_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "offerproof"."briefs"("id") ON DELETE cascade
);

--------------------------------------------------------------------------------
-- Negotiation
--------------------------------------------------------------------------------

CREATE TABLE "offerproof"."counteroffers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid NOT NULL,
  "brief_id" uuid,
  "version" integer NOT NULL,
  "state" "offerproof"."counteroffer_state" DEFAULT 'draft' NOT NULL,
  "policy_name" "offerproof"."policy_name" NOT NULL,
  "lambda_bps" integer NOT NULL,
  "verdict" "offerproof"."verdict" NOT NULL,
  "opening_anchor_recurring_micros" bigint,
  "requested_base_salary_micros" bigint,
  "currency" text DEFAULT 'USD' NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "sent_at" timestamptz,
  CONSTRAINT "counteroffers_engagement_version_key" UNIQUE ("engagement_id", "version"),
  CONSTRAINT "counteroffers_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE cascade,
  CONSTRAINT "counteroffers_brief_id_fkey" FOREIGN KEY ("brief_id") REFERENCES "offerproof"."briefs"("id") ON DELETE set null
);
CREATE INDEX "counteroffers_engagement_idx" ON "offerproof"."counteroffers" ("engagement_id", "state");

CREATE TABLE "offerproof"."counter_components" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "counteroffer_id" uuid NOT NULL,
  "ordinal" integer NOT NULL,
  "axis" "offerproof"."axis" NOT NULL,
  "kind" "offerproof"."component_kind",
  "label" text NOT NULL,
  "delta_micros" bigint NOT NULL,
  "absolute_ask_micros" bigint NOT NULL,
  "currency" text DEFAULT 'USD' NOT NULL,
  "rationale" text NOT NULL,
  "calculation_id" uuid,
  CONSTRAINT "counter_components_counteroffer_ordinal_key" UNIQUE ("counteroffer_id", "ordinal"),
  CONSTRAINT "counter_components_counteroffer_id_fkey" FOREIGN KEY ("counteroffer_id") REFERENCES "offerproof"."counteroffers"("id") ON DELETE cascade,
  CONSTRAINT "counter_components_calculation_id_fkey" FOREIGN KEY ("calculation_id") REFERENCES "offerproof"."calculations"("id") ON DELETE set null
);

CREATE TABLE "offerproof"."negotiation_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid NOT NULL,
  "counteroffer_id" uuid,
  "kind" "offerproof"."negotiation_event_kind" NOT NULL,
  "detail_json" jsonb,
  "recorded_by_user_id" uuid,
  "occurred_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "negotiation_events_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE cascade,
  CONSTRAINT "negotiation_events_counteroffer_id_fkey" FOREIGN KEY ("counteroffer_id") REFERENCES "offerproof"."counteroffers"("id") ON DELETE set null,
  CONSTRAINT "negotiation_events_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "offerproof"."users"("id")
);
CREATE INDEX "negotiation_events_engagement_idx" ON "offerproof"."negotiation_events" ("engagement_id", "occurred_at");

-- outcomes_id_engagement_key exists so outcome_components can carry a COMPOSITE
-- FK and be structurally unable to cross engagements.
CREATE TABLE "offerproof"."outcomes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid NOT NULL,
  "state" "offerproof"."outcome_state" DEFAULT 'unknown' NOT NULL,
  "overall_verification" "offerproof"."verification_level" DEFAULT 'self_reported' NOT NULL,
  "accepted_at" timestamptz,
  "reported_at" timestamptz DEFAULT now() NOT NULL,
  "verified_by_user_id" uuid,
  "note" text,
  CONSTRAINT "outcomes_engagement_key" UNIQUE ("engagement_id"),
  CONSTRAINT "outcomes_id_engagement_key" UNIQUE ("id", "engagement_id"),
  CONSTRAINT "outcomes_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE cascade,
  CONSTRAINT "outcomes_verified_by_user_id_fkey" FOREIGN KEY ("verified_by_user_id") REFERENCES "offerproof"."users"("id")
);

CREATE TABLE "offerproof"."outcome_components" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "outcome_id" uuid NOT NULL,
  "engagement_id" uuid NOT NULL,
  "axis" "offerproof"."axis" NOT NULL,
  "kind" "offerproof"."component_kind",
  "before_micros" bigint NOT NULL,
  "after_micros" bigint NOT NULL,
  "currency" text DEFAULT 'USD' NOT NULL,
  "verification" "offerproof"."verification_level" DEFAULT 'self_reported' NOT NULL,
  CONSTRAINT "outcome_components_outcome_engagement_fkey" FOREIGN KEY ("outcome_id", "engagement_id") REFERENCES "offerproof"."outcomes"("id", "engagement_id") ON DELETE cascade
);
CREATE INDEX "outcome_components_outcome_idx" ON "offerproof"."outcome_components" ("outcome_id");

CREATE TABLE "offerproof"."outcome_evidence" (
  "outcome_id" uuid NOT NULL,
  "document_id" uuid NOT NULL,
  "note" text,
  CONSTRAINT "outcome_evidence_pkey" PRIMARY KEY ("outcome_id", "document_id"),
  CONSTRAINT "outcome_evidence_outcome_id_fkey" FOREIGN KEY ("outcome_id") REFERENCES "offerproof"."outcomes"("id") ON DELETE cascade,
  CONSTRAINT "outcome_evidence_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "offerproof"."documents"("id") ON DELETE restrict
);

--------------------------------------------------------------------------------
-- Governance
--------------------------------------------------------------------------------

CREATE TABLE "offerproof"."consents" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "engagement_id" uuid,
  "kind" "offerproof"."consent_kind" NOT NULL,
  "granted" boolean NOT NULL,
  "policy_version" text NOT NULL,
  "text_sha256" text NOT NULL,
  "granted_at" timestamptz DEFAULT now() NOT NULL,
  "revoked_at" timestamptz,
  "request_ip_digest" text,
  CONSTRAINT "consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "offerproof"."users"("id") ON DELETE cascade,
  CONSTRAINT "consents_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE cascade
);
CREATE INDEX "consents_user_kind_idx" ON "offerproof"."consents" ("user_id", "kind", "granted_at");

CREATE TABLE "offerproof"."data_subject_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "kind" "offerproof"."dsr_kind" NOT NULL,
  "state" "offerproof"."dsr_state" DEFAULT 'received' NOT NULL,
  "requested_at" timestamptz DEFAULT now() NOT NULL,
  "verified_at" timestamptz,
  "completed_at" timestamptz,
  "result_blob_key" text,
  "note" text,
  CONSTRAINT "data_subject_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "offerproof"."users"("id") ON DELETE cascade
);
CREATE INDEX "data_subject_requests_user_idx" ON "offerproof"."data_subject_requests" ("user_id", "state");

CREATE TABLE "offerproof"."demo_cases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "slug" text NOT NULL,
  "engagement_id" uuid,
  "title" text NOT NULL,
  "description" text,
  "fixture_version" text NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "published_at" timestamptz,
  CONSTRAINT "demo_cases_slug_key" UNIQUE ("slug"),
  CONSTRAINT "demo_cases_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE set null
);

--------------------------------------------------------------------------------
-- Benchmark
--
-- THE CONTAMINATION BARRIER. Three mechanisms, all enforced by Postgres:
--   1. data_class DEFAULT 'customer'
--   2. CHECK (data_class = 'customer')
--   3. COMPOSITE FK (engagement_id, data_class) -> engagements(id, data_class)
--
-- A demo engagement carries data_class 'demo_fixture'. Contributing it would
-- require either a row whose data_class is not 'customer' (CHECK rejects) or a
-- row asserting the engagement is 'customer' (FK finds no such pair). There is
-- deliberately NO is_demo boolean and NO "WHERE is_demo = false" filter: a
-- forgotten filter is a silent leak, a violated constraint is an error.
--------------------------------------------------------------------------------

CREATE TABLE "offerproof"."benchmark_contributions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "engagement_id" uuid NOT NULL,
  "data_class" "offerproof"."data_class" DEFAULT 'customer' NOT NULL,
  "outcome_id" uuid,
  "consent_id" uuid NOT NULL,
  "employer_id" uuid,
  "role_family" text NOT NULL,
  "level" text,
  "geo_code" text,
  "currency" text DEFAULT 'USD' NOT NULL,
  "base_before_micros" bigint NOT NULL,
  "base_after_micros" bigint NOT NULL,
  "total_recurring_before_micros" bigint NOT NULL,
  "total_recurring_after_micros" bigint NOT NULL,
  "contributed_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "benchmark_contributions_customer_only" CHECK ("data_class" = 'customer'),
  CONSTRAINT "benchmark_contributions_engagement_key" UNIQUE ("engagement_id"),
  CONSTRAINT "benchmark_contributions_engagement_data_class_fkey" FOREIGN KEY ("engagement_id", "data_class") REFERENCES "offerproof"."engagements"("id", "data_class") ON DELETE cascade,
  CONSTRAINT "benchmark_contributions_outcome_id_fkey" FOREIGN KEY ("outcome_id") REFERENCES "offerproof"."outcomes"("id") ON DELETE set null,
  CONSTRAINT "benchmark_contributions_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "offerproof"."consents"("id") ON DELETE restrict,
  CONSTRAINT "benchmark_contributions_employer_id_fkey" FOREIGN KEY ("employer_id") REFERENCES "offerproof"."employers"("id") ON DELETE set null
);
CREATE INDEX "benchmark_contributions_cell_idx" ON "offerproof"."benchmark_contributions" ("role_family", "level", "geo_code");

CREATE TABLE "offerproof"."benchmark_releases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "release_key" text NOT NULL,
  "state" "offerproof"."benchmark_release_state" DEFAULT 'draft' NOT NULL,
  "min_cell_size" integer DEFAULT 5 NOT NULL,
  "method_version" text NOT NULL,
  "input_manifest_sha256" text NOT NULL,
  "computed_at" timestamptz DEFAULT now() NOT NULL,
  "published_at" timestamptz,
  CONSTRAINT "benchmark_releases_key_key" UNIQUE ("release_key")
);

CREATE TABLE "offerproof"."benchmark_cells" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "release_id" uuid NOT NULL,
  "role_family" text NOT NULL,
  "level" text DEFAULT '' NOT NULL,
  "geo_code" text DEFAULT '' NOT NULL,
  "n" integer NOT NULL,
  "currency" text DEFAULT 'USD' NOT NULL,
  "p25_micros" bigint NOT NULL,
  "p50_micros" bigint NOT NULL,
  "p75_micros" bigint NOT NULL,
  CONSTRAINT "benchmark_cells_release_cell_key" UNIQUE ("release_id", "role_family", "level", "geo_code"),
  CONSTRAINT "benchmark_cells_release_id_fkey" FOREIGN KEY ("release_id") REFERENCES "offerproof"."benchmark_releases"("id") ON DELETE cascade
);

--------------------------------------------------------------------------------
-- Audit
--------------------------------------------------------------------------------

CREATE TABLE "offerproof"."audit_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "actor_user_id" uuid,
  "actor_session_id" uuid,
  "engagement_id" uuid,
  "request_id" text NOT NULL,
  "action" "offerproof"."audit_action" NOT NULL,
  "target_type" text NOT NULL,
  "target_id" text,
  "sanitized_before_json" jsonb,
  "sanitized_after_json" jsonb,
  "occurred_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "audit_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "offerproof"."users"("id") ON DELETE set null,
  CONSTRAINT "audit_events_actor_session_id_fkey" FOREIGN KEY ("actor_session_id") REFERENCES "offerproof"."sessions"("id") ON DELETE set null,
  CONSTRAINT "audit_events_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "offerproof"."engagements"("id") ON DELETE set null
);
CREATE INDEX "audit_events_actor_idx" ON "offerproof"."audit_events" ("actor_user_id", "occurred_at");
CREATE INDEX "audit_events_engagement_idx" ON "offerproof"."audit_events" ("engagement_id", "occurred_at");
CREATE INDEX "audit_events_request_idx" ON "offerproof"."audit_events" ("request_id");

--------------------------------------------------------------------------------
-- APPEND-ONLY AUDIT LOG
--
-- audit_events must be INSERT-only for the application role. Grants are applied
-- separately (they need the role name, which differs per environment, and they
-- must not be owned by a migration the app role can itself replay). Run, as the
-- schema owner, once per environment:
--
--   REVOKE UPDATE, DELETE ON "offerproof"."audit_events" FROM "offerproof_app";
--   GRANT  INSERT, SELECT ON "offerproof"."audit_events" TO   "offerproof_app";
--
-- The same treatment applies to the immutable evidence tables, where a rewrite
-- would silently invalidate every citation already published:
--
--   REVOKE UPDATE, DELETE ON "offerproof"."source_snapshots" FROM "offerproof_app";
--   REVOKE UPDATE, DELETE ON "offerproof"."source_passages"  FROM "offerproof_app";
--   REVOKE UPDATE, DELETE ON "offerproof"."step_events"      FROM "offerproof_app";
--
-- An audit log the application can rewrite is not an audit log.
--------------------------------------------------------------------------------
