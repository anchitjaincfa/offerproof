import { eq } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { operatorGrants } from "@/db/schema";
import {
  evaluateOperator,
  type OperatorRejection,
  type OperatorRole,
} from "./policy";
import type { ResolvedSession } from "./session";

/**
 * Operator authorization.
 *
 * THE RULE: the role is read from `operator_grants` on EVERY operator request
 * and is never cached — not in the session row, not in the cookie, not in a
 * process-level memo.
 *
 * The reason is the revocation story. This product's operators can approve a
 * brief that goes to a customer under our name. When a grant is pulled — someone
 * leaves, or an account is suspected compromised — "effective immediately" has
 * to mean the next request, not the next login. A role copied onto a session at
 * login keeps working for as long as that session lives, which is exactly the
 * window an attacker is in.
 *
 * The cost is one indexed lookup per operator request. That is the correct
 * price for immediate revocation.
 */

export type OperatorCheck =
  | { readonly ok: true; readonly role: OperatorRole }
  | { readonly ok: false; readonly reason: OperatorRejection };

export async function checkOperator(
  session: ResolvedSession,
  required: OperatorRole = "reviewer",
  options: { readonly now?: Date; readonly db?: Db } = {},
): Promise<OperatorCheck> {
  const now = options.now ?? new Date();
  const db = options.db ?? getDb();

  // Every grant for the user, revoked ones included: the policy function needs
  // to distinguish "never had one" from "had one and it was taken away", and
  // the audit log is more useful when it can say which.
  const rows = await db
    .select({ role: operatorGrants.role, revokedAt: operatorGrants.revokedAt })
    .from(operatorGrants)
    .where(eq(operatorGrants.userId, session.userId));

  const verdict = evaluateOperator(rows, required, now);
  if (!verdict.ok) return verdict;

  const live = rows.filter((r) => r.revokedAt === null || r.revokedAt.getTime() > now.getTime());
  const role: OperatorRole = live.some((r) => r.role === "admin") ? "admin" : "reviewer";
  return { ok: true, role };
}

/** Throwing variant for route handlers that treat denial as terminal. */
export class OperatorDeniedError extends Error {
  constructor(readonly reason: OperatorRejection) {
    super(`operator access denied: ${reason}`);
    this.name = "OperatorDeniedError";
  }
}

export async function requireOperator(
  session: ResolvedSession,
  required: OperatorRole = "reviewer",
  options: { readonly now?: Date; readonly db?: Db } = {},
): Promise<OperatorRole> {
  const check = await checkOperator(session, required, options);
  if (!check.ok) throw new OperatorDeniedError(check.reason);
  return check.role;
}
