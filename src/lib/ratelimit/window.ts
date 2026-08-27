/**
 * The pure core of the fixed-window limiter.
 *
 * Everything that decides anything lives here, with no database and no clock of
 * its own, so the decisions are unit-testable without a Postgres instance.
 */

export interface WindowPolicy {
  /** Bucket namespace. Keys from different namespaces never collide. */
  readonly namespace: string;
  readonly limit: number;
  readonly windowMs: number;
}

export interface WindowDecision {
  readonly allowed: boolean;
  readonly count: number;
  readonly limit: number;
  readonly remaining: number;
  readonly windowStart: Date;
  readonly resetAt: Date;
  readonly retryAfterSeconds: number;
}

/**
 * Floor `now` to the window boundary.
 *
 * Aligning to absolute epoch time rather than to first-request time is what
 * makes the increment a pure upsert: two concurrent requests compute the same
 * bucket key and collide on the primary key instead of racing to create two
 * different rows.
 */
export function windowStartFor(now: Date, windowMs: number): Date {
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new RangeError("windowMs must be a positive number");
  }
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

export function windowExpiryFor(windowStart: Date, windowMs: number): Date {
  // Two windows of slack so a row is still readable for diagnostics after the
  // window it describes has closed, without growing the table unboundedly.
  return new Date(windowStart.getTime() + windowMs * 2);
}

/**
 * Decide, given the post-increment count.
 *
 * The count is the value AFTER this request was recorded, so the comparison is
 * `count <= limit`: a limit of 5 permits the 5th request and rejects the 6th.
 */
export function decide(count: number, policy: WindowPolicy, now: Date): WindowDecision {
  const windowStart = windowStartFor(now, policy.windowMs);
  const resetAt = new Date(windowStart.getTime() + policy.windowMs);
  const allowed = count <= policy.limit;
  return {
    allowed,
    count,
    limit: policy.limit,
    remaining: Math.max(0, policy.limit - count),
    windowStart,
    resetAt,
    retryAfterSeconds: allowed
      ? 0
      : Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000)),
  };
}

/**
 * Combine several independent decisions.
 *
 * ALL must pass. A request is limited by IP prefix AND by normalized email:
 * one attacker rotating addresses against a single mailbox is stopped by the
 * email bucket, and one address spraying many mailboxes is stopped by the IP
 * bucket. Either check alone leaves the other attack wide open.
 */
export function combine(decisions: readonly WindowDecision[]): WindowDecision {
  if (decisions.length === 0) {
    throw new RangeError("combine() requires at least one decision");
  }
  const blocked = decisions.filter((d) => !d.allowed);
  if (blocked.length === 0) {
    // Report the tightest remaining budget, so headers do not over-promise.
    return decisions.reduce((a, b) => (a.remaining <= b.remaining ? a : b));
  }
  // Report the LONGEST wait: telling the caller to retry sooner than the
  // strictest bucket allows just guarantees a second rejection.
  return blocked.reduce((a, b) => (a.retryAfterSeconds >= b.retryAfterSeconds ? a : b));
}
