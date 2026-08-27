import { index, jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { offerproof } from "./_schema";
import { engagements } from "./engagement";
import { sessions, users } from "./identity";

export const auditActionEnum = offerproof.enum("audit_action", [
  "login_requested",
  "login_succeeded",
  "login_failed",
  "logout",
  "session_rotated",
  "grant_granted",
  "grant_revoked",
  "engagement_created",
  "document_uploaded",
  "offer_corrected",
  "brief_approved",
  "brief_rejected",
  "brief_published",
  "counteroffer_sent",
  "outcome_recorded",
  "consent_changed",
  "dsr_received",
  "dsr_completed",
]);

/**
 * APPEND-ONLY. The migration ships a REVOKE UPDATE, DELETE note; the grant is
 * applied out-of-band by the role that owns the schema. An audit log the
 * application can rewrite is not an audit log.
 *
 * Before/after payloads are stored SANITIZED — the redactor runs first, so a
 * diff of a salary field records that it changed, not what it changed to.
 */
export const auditEvents = offerproof.table(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorSessionId: uuid("actor_session_id").references(() => sessions.id, {
      onDelete: "set null",
    }),
    engagementId: uuid("engagement_id").references(() => engagements.id, { onDelete: "set null" }),
    requestId: text("request_id").notNull(),
    action: auditActionEnum("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    sanitizedBeforeJson: jsonb("sanitized_before_json"),
    sanitizedAfterJson: jsonb("sanitized_after_json"),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("audit_events_actor_idx").on(t.actorUserId, t.occurredAt),
    index("audit_events_engagement_idx").on(t.engagementId, t.occurredAt),
    index("audit_events_request_idx").on(t.requestId),
  ],
);
