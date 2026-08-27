/**
 * Retry policy: classification, backoff, and the terminal states.
 *
 * The distinction that matters is PERMANENT versus TRANSIENT. Retrying a
 * transient failure is the point of the machine; retrying a permanent one is
 * pure waste — five attempts at parsing a malformed document produce five
 * identical errors, five model bills, and a forty-minute delay before anyone
 * learns the document was malformed.
 */

export type FailureClass = "transient" | "permanent";

export interface ClassifiedFailure {
  readonly class: FailureClass;
  readonly code: string;
  /** Already safe to persist: no stack, no request body, no user content. */
  readonly message: string;
}

/** Transport and OS-level errors that resolve themselves on a retry. */
const TRANSIENT_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
  "EAI_AGAIN",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
]);

/**
 * 4xx statuses that are nonetheless worth retrying.
 *
 * 408 and 425 are explicit invitations to try again. 429 is rate limiting,
 * which is transient by definition. Every other 4xx says the REQUEST is wrong,
 * and sending it again unchanged cannot fix it.
 */
const RETRYABLE_CLIENT_STATUSES = new Set([408, 425, 429]);

/** Error class names that mean "the input was wrong", never "try again". */
const PERMANENT_ERROR_NAMES = new Set([
  "TypeError",
  "SyntaxError",
  "RangeError",
  "ReferenceError",
  "ZodError",
  "ValidationError",
  "ContractViolationError",
]);

function statusOf(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null;
  const o = error as Record<string, unknown>;
  for (const key of ["status", "statusCode", "httpStatus"]) {
    const value = o[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  const response = o.response as Record<string, unknown> | undefined;
  if (response && typeof response.status === "number") return response.status;
  return null;
}

function codeOf(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const value = (error as Record<string, unknown>).code;
  return typeof value === "string" ? value : null;
}

/**
 * Classify a thrown value.
 *
 * The DEFAULT IS TRANSIENT. An unrecognized failure is more likely to be an
 * outage than a contract violation, and the attempt ceiling bounds the damage
 * either way: an unknown permanent failure costs `maxAttempts` retries and then
 * lands in `dead`, whereas an unknown transient failure misclassified as
 * permanent silently drops work the user paid for.
 */
export function classifyFailure(error: unknown): ClassifiedFailure {
  const status = statusOf(error);
  const code = codeOf(error);
  const name = error instanceof Error ? error.name : "UnknownError";
  const rawMessage = error instanceof Error ? error.message : String(error);
  // Bound the message: an error from a document parser can carry the document.
  const message = rawMessage.slice(0, 500);

  if (code && TRANSIENT_CODES.has(code)) {
    return { class: "transient", code, message };
  }
  if (name === "AbortError" || code === "ABORT_ERR") {
    return { class: "transient", code: "aborted", message };
  }
  if (status !== null) {
    if (status >= 500) return { class: "transient", code: `http_${status}`, message };
    if (RETRYABLE_CLIENT_STATUSES.has(status)) {
      return { class: "transient", code: `http_${status}`, message };
    }
    if (status >= 400) return { class: "permanent", code: `http_${status}`, message };
  }
  if (PERMANENT_ERROR_NAMES.has(name)) {
    return { class: "permanent", code: name, message };
  }
  return { class: "transient", code: code ?? name, message };
}

/* -------------------------------------------------------------------------- */
/* Backoff                                                                     */
/* -------------------------------------------------------------------------- */

export interface BackoffOptions {
  readonly baseMs?: number;
  readonly maxMs?: number;
  /** Injectable for tests. Must return [0, 1). */
  readonly random?: () => number;
}

const DEFAULT_BASE_MS = 2_000;
const DEFAULT_MAX_MS = 5 * 60 * 1000;

/**
 * Exponential backoff with FULL jitter.
 *
 * Full jitter (`random() * capped`) rather than the exponential value itself,
 * because a batch of steps that failed together on a provider outage would
 * otherwise all retry at the same instant, re-create the load spike, and fail
 * together again. Spreading the retries across the whole interval is what turns
 * a thundering herd into a trickle.
 */
export function computeBackoffMs(attempt: number, options: BackoffOptions = {}): number {
  const base = options.baseMs ?? DEFAULT_BASE_MS;
  const max = options.maxMs ?? DEFAULT_MAX_MS;
  const random = options.random ?? Math.random;
  const safeAttempt = Math.max(1, Math.floor(attempt));
  // Cap the exponent before the multiply so a large attempt count cannot
  // overflow into Infinity.
  const exponent = Math.min(safeAttempt - 1, 30);
  const capped = Math.min(max, base * 2 ** exponent);
  return Math.floor(random() * capped);
}

/* -------------------------------------------------------------------------- */
/* The next state                                                              */
/* -------------------------------------------------------------------------- */

export type PostFailureState = "pending" | "failed" | "dead";

export interface FailurePlan {
  readonly state: PostFailureState;
  /** When the step becomes claimable again. Equal to `now` for terminal states. */
  readonly availableAt: Date;
  readonly retryInMs: number;
  readonly failure: ClassifiedFailure;
}

/**
 * Decide what happens to a step that just threw.
 *
 *   permanent            -> `failed`  (terminal, and typed, so a join can see
 *                                      it is terminal and stop waiting)
 *   transient, budget    -> `pending` (retry after backoff)
 *   transient, exhausted -> `dead`    (terminal; a human decides what next)
 *
 * `failed` and `dead` are both terminal and deliberately distinct: `failed`
 * means we know why and retrying cannot help, `dead` means we ran out of
 * patience. They call for different responses from an operator.
 */
export function planAfterFailure(input: {
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly error: unknown;
  readonly now: Date;
  readonly backoff?: BackoffOptions;
}): FailurePlan {
  const failure = classifyFailure(input.error);

  if (failure.class === "permanent") {
    return { state: "failed", availableAt: input.now, retryInMs: 0, failure };
  }
  if (input.attempt >= input.maxAttempts) {
    return { state: "dead", availableAt: input.now, retryInMs: 0, failure };
  }
  const retryInMs = computeBackoffMs(input.attempt, input.backoff);
  return {
    state: "pending",
    availableAt: new Date(input.now.getTime() + retryInMs),
    retryInMs,
    failure,
  };
}
