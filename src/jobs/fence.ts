/**
 * Lease fencing.
 *
 * This is the single most important file in the job machine, and its whole
 * subject is a race that is easy to get almost right.
 *
 * A worker claims a step by writing `state='running'`, a random `lease_token`,
 * and a `lease_until` deadline. It then goes off and does slow work — a model
 * call, an HTTP fetch — with no transaction held. If it stalls (GC pause, a
 * container freeze, a network partition it has not noticed yet) its lease
 * expires and a reaper makes the row claimable again. A replacement worker
 * picks it up. Eventually the original worker wakes up and tries to write its
 * result.
 *
 * That original worker is a ZOMBIE. Its result may be stale, it may be a
 * duplicate, and it may overwrite the replacement's correct output.
 *
 * THE FENCE IS THREE CONDITIONS, NOT ONE:
 *
 *     WHERE state = 'running'
 *       AND lease_token = $token
 *       AND lease_until > now()
 *
 * The tempting simplification is to check only `lease_token = $token`, on the
 * reasoning that a replacement worker would have written a new token and the
 * zombie's write would therefore miss. That reasoning has a hole exactly the
 * size of the interval between lease expiry and the replacement's claim:
 *
 *     t0  worker A claims;   token=T1, lease_until=t0+60s
 *     t60 A's lease expires. Nobody has reaped or re-claimed yet.
 *         The row STILL reads state='running', lease_token=T1.
 *     t61 A wakes up and writes. `lease_token = T1` matches. The write lands.
 *     t62 the reaper runs, sees a completed step, and moves on.
 *
 * A wrote after it had lost the right to. Nothing detects it, because from the
 * database's point of view a legitimate worker completed its work. The
 * `lease_until > now()` condition is what makes that write miss, and it is
 * required regardless of how promptly the reaper runs — a reaper that is fast
 * enough to close the window is a reaper you are now depending on for
 * correctness rather than for hygiene.
 *
 * This exact simplification was raised in review. Do not make it.
 */

export type FenceRejection = "not_running" | "no_lease" | "token_mismatch" | "lease_expired";

export interface LeaseState {
  readonly state: string;
  readonly leaseToken: string | null;
  readonly leaseUntil: Date | null;
}

export type FenceDecision =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: FenceRejection };

/**
 * The predicate, as a pure function.
 *
 * The enforcement is the WHERE clause in steps.ts — a check here followed by an
 * unguarded UPDATE would reintroduce the very race this closes. This exists so
 * the rule can be tested exhaustively, and so a rejected write can be
 * classified for the step event log.
 */
export function evaluateFence(
  row: LeaseState | null,
  input: { readonly leaseToken: string; readonly now: Date },
): FenceDecision {
  if (!row) return { ok: false, reason: "not_running" };
  if (row.state !== "running") return { ok: false, reason: "not_running" };
  if (row.leaseToken === null) return { ok: false, reason: "no_lease" };
  if (row.leaseToken !== input.leaseToken) return { ok: false, reason: "token_mismatch" };
  if (row.leaseUntil === null) return { ok: false, reason: "no_lease" };
  if (row.leaseUntil.getTime() <= input.now.getTime()) {
    return { ok: false, reason: "lease_expired" };
  }
  return { ok: true };
}

/**
 * The three conditions, named.
 *
 * A test asserts that the real UPDATE in steps.ts still mentions every one of
 * them, so a well-meaning simplification fails the suite rather than silently
 * reopening the window described above.
 */
export const FENCE_CONDITIONS = [
  "state = 'running'",
  "lease_token = $leaseToken",
  "lease_until > $now",
] as const;

export const DEFAULT_LEASE_MS = 60_000;

/**
 * A lease deadline is always computed from the CURRENT time, never extended
 * from the old deadline. Extending from the old value lets a worker that has
 * already overrun accumulate credit it never earned.
 */
export function leaseDeadline(now: Date, leaseMs: number = DEFAULT_LEASE_MS): Date {
  if (!Number.isFinite(leaseMs) || leaseMs <= 0) {
    throw new RangeError("leaseMs must be a positive number");
  }
  return new Date(now.getTime() + leaseMs);
}

/**
 * True when a lease has lapsed and the row is eligible for reaping.
 *
 * Note this is NOT the inverse of the fence: a row can be reapable and a
 * zombie's write still needs to miss, which is why both checks exist.
 */
export function isLeaseExpired(row: LeaseState, now: Date): boolean {
  if (row.state !== "running") return false;
  if (!row.leaseUntil) return true;
  return row.leaseUntil.getTime() <= now.getTime();
}
