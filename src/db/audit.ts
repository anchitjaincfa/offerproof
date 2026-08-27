import { getDb, type Db } from "@/db/client";
import { auditEvents } from "@/db/schema";
import { redactValue } from "@/lib/redact";
import { toJsonColumn } from "./json";

/**
 * Append-only audit writes.
 *
 * Two invariants, both enforced here rather than trusted to call sites:
 *
 *   1. Payloads pass through the redactor. An audit diff of a corrected salary
 *      records THAT it changed, never to what — the audit log is read by more
 *      people than the data it describes is.
 *   2. Payloads pass through the wire encoder, so a bigint microunit does not
 *      throw inside JSON.stringify and lose the audit record along with the
 *      request that produced it.
 *
 * The table itself is INSERT-only for the application role; see the REVOKE note
 * at the end of drizzle/0000_init.sql.
 */

export type AuditAction = typeof auditEvents.$inferInsert.action;

export interface AuditInput {
  readonly requestId: string;
  readonly action: AuditAction;
  readonly targetType: string;
  readonly targetId?: string | null;
  readonly actorUserId?: string | null;
  readonly actorSessionId?: string | null;
  readonly engagementId?: string | null;
  readonly before?: unknown;
  readonly after?: unknown;
  readonly now?: Date;
  readonly db?: Db;
}

export async function recordAuditEvent(input: AuditInput): Promise<void> {
  const db = input.db ?? getDb();
  await db.insert(auditEvents).values({
    requestId: input.requestId,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    actorUserId: input.actorUserId ?? null,
    actorSessionId: input.actorSessionId ?? null,
    engagementId: input.engagementId ?? null,
    sanitizedBeforeJson:
      input.before === undefined ? null : toJsonColumn(redactValue(input.before)),
    sanitizedAfterJson:
      input.after === undefined ? null : toJsonColumn(redactValue(input.after)),
    occurredAt: input.now ?? new Date(),
  });
}

/**
 * Audit writes must never take down the request they describe.
 *
 * A failed INSERT here is a monitoring problem, not a reason to 500 a login
 * that already succeeded. The failure is logged (redacted) and swallowed.
 */
export async function recordAuditEventBestEffort(input: AuditInput): Promise<void> {
  try {
    await recordAuditEvent(input);
  } catch (error) {
    console.error(
      "audit_write_failed",
      JSON.stringify(redactValue({ action: input.action, requestId: input.requestId, error })),
    );
  }
}
