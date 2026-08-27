/**
 * PII redaction for anything that leaves the process: log lines, stored prompts,
 * audit diffs, sanitized error payloads.
 *
 * Design stance: this is a LAST LINE OF DEFENCE, not the primary control. The
 * primary control is not putting salaries and email addresses into log lines in
 * the first place. But a stack trace from a parser will happily contain the
 * offer letter's text, and `agent_runs.prompt_redacted_json` exists precisely
 * because the raw prompt is not safe to keep.
 *
 * It therefore errs toward over-redaction. A log line that loses a legitimate
 * number is an inconvenience; a log line that keeps someone's salary is an
 * incident.
 *
 * Pure and dependency-free: no I/O, no imports, deterministic output.
 */

export const REDACTED = "[redacted]" as const;

export interface RedactOptions {
  /** Maximum recursion depth for objects/arrays. Beyond it, values are dropped. */
  readonly maxDepth?: number;
  /** Maximum characters kept per string before truncation. */
  readonly maxStringLength?: number;
}

const DEFAULTS = { maxDepth: 8, maxStringLength: 4_000 } as const;

/**
 * Key names whose VALUE is always destroyed regardless of shape. Matched
 * case-insensitively against a normalized key (non-alphanumerics stripped), so
 * `access_token`, `accessToken`, and `ACCESS-TOKEN` all hit.
 */
const SENSITIVE_KEY_FRAGMENTS = [
  "password",
  "passwd",
  "secret",
  "token",
  "apikey",
  "authorization",
  "auth",
  "cookie",
  "session",
  "csrf",
  "pepper",
  "privatekey",
  "credential",
  "signature",
  "email",
  "phone",
  "ssn",
  "taxid",
  "dob",
  "address",
  "salary",
  "compensation",
  "micros",
  "amount",
];

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function isSensitiveKey(key: string): boolean {
  const k = normalizeKey(key);
  return SENSITIVE_KEY_FRAGMENTS.some((frag) => k.includes(frag));
}

/* -------------------------------------------------------------------------- */
/* Free-text patterns                                                          */
/* -------------------------------------------------------------------------- */

/** RFC-ish enough. Deliberately greedy on the local part. */
const EMAIL_RE = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g;

/**
 * Phone numbers, international and NANP. Requires 7+ digits so that a year,
 * a port number, or a small count survives.
 */
const PHONE_RE =
  /(?:\+\d{1,3}[\s.\-]?)?(?:\(\d{2,4}\)[\s.\-]?)?\d{2,4}(?:[\s.\-]\d{2,4}){1,4}\b/g;

/** $120,000 / USD 120000 / 120,000 USD / 120k. */
const MONEY_RE =
  /(?:[$£€¥]\s?\d[\d,._]*(?:\.\d+)?\s?[kKmM]?\b)|(?:\b(?:USD|EUR|GBP|CAD|AUD|INR|JPY)\s?\d[\d,._]*(?:\.\d+)?\s?[kKmM]?\b)|(?:\b\d[\d,._]*(?:\.\d+)?\s?(?:USD|EUR|GBP|CAD|AUD|INR|JPY)\b)|(?:\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b)|(?:\b\d{2,7}[kK]\b)/g;

/**
 * Anything that LOOKS like a bearer secret: long high-entropy runs of
 * base64url/hex, JWT-shaped triples, and common provider prefixes.
 *
 * The 24-character floor is chosen above a UUID segment and below our own
 * 32-byte base64url tokens (43 chars), so real secrets are always caught.
 */
const TOKEN_RE = new RegExp(
  [
    // Provider-prefixed keys: sk-..., ghp_..., re_..., xoxb-...
    String.raw`\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|re|xox[abprs]|AKIA|ASIA)[-_][A-Za-z0-9_\-]{12,}\b`,
    // JWT: three base64url segments.
    String.raw`\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\b`,
    // Bare high-entropy blobs.
    String.raw`\b[A-Za-z0-9_\-]{24,}={0,2}\b`,
    // Hex digests.
    String.raw`\b[0-9a-fA-F]{32,}\b`,
  ].join("|"),
  "g",
);

/** ISO-8601 dates and timestamps are not phone numbers. */
const DATE_LIKE_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/;

/** A base64url/hex run that is really a UUID must not be treated as a secret. */
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * Redact free text.
 *
 * ORDER MATTERS. Emails go first: an address contains a dot-separated run that
 * the phone pattern would otherwise chew into. Tokens go before money so a
 * long digit run inside an API key is not mistaken for a salary.
 */
export function redactText(input: string, options: RedactOptions = {}): string {
  const maxLen = options.maxStringLength ?? DEFAULTS.maxStringLength;
  let out = input;
  out = out.replace(EMAIL_RE, REDACTED);
  out = out.replace(TOKEN_RE, (match) => (UUID_RE.test(match) ? match : REDACTED));
  out = out.replace(MONEY_RE, REDACTED);
  out = out.replace(PHONE_RE, (match) => {
    // An ISO timestamp is a run of digits with separators too. Redacting the
    // clock out of every log line would make the logs useless without making
    // anyone safer, so dates are explicitly spared.
    if (DATE_LIKE_RE.test(match.trim())) return match;
    const digits = match.replace(/\D/g, "");
    return digits.length >= 7 ? REDACTED : match;
  });
  if (out.length > maxLen) out = `${out.slice(0, maxLen)}…[truncated]`;
  return out;
}

/* -------------------------------------------------------------------------- */
/* Structured values                                                           */
/* -------------------------------------------------------------------------- */

export type Redactable = unknown;

/**
 * Deep-redact a JSON-ish value.
 *
 * bigint is stringified rather than dropped, because a bigint that reached a
 * log is a microunit money value and JSON.stringify would throw on it — a
 * throwing logger is worse than a redacted one.
 */
export function redactValue(value: Redactable, options: RedactOptions = {}): unknown {
  return walk(value, 0, options.maxDepth ?? DEFAULTS.maxDepth, options);
}

function walk(value: unknown, depth: number, maxDepth: number, options: RedactOptions): unknown {
  if (value === null || value === undefined) return value;
  if (depth > maxDepth) return "[depth-limit]";

  switch (typeof value) {
    case "string":
      return redactText(value, options);
    case "number":
    case "boolean":
      return value;
    case "bigint":
      return REDACTED;
    case "function":
    case "symbol":
      return "[unserializable]";
    default:
      break;
  }

  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactText(value.message, options),
      // Stacks routinely embed source text. Keep the frames, redact the content.
      stack: value.stack ? redactText(value.stack, options) : undefined,
    };
  }
  if (Array.isArray(value)) {
    return value.map((v) => walk(v, depth + 1, maxDepth, options));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = isSensitiveKey(k) ? REDACTED : walk(v, depth + 1, maxDepth, options);
    }
    return out;
  }
      return "[unserializable]";
}

/**
 * Build the payload for `agent_runs.prompt_redacted_json`.
 *
 * The prompt is the single most dangerous thing we persist: it contains the
 * user's offer letter verbatim. We keep enough to debug a bad generation —
 * role, version, message shape, lengths — and redact the content itself.
 */
export function redactPrompt(prompt: {
  readonly promptVersion: string;
  readonly messages: readonly { readonly role: string; readonly content: string }[];
}): unknown {
  return {
    promptVersion: prompt.promptVersion,
    messages: prompt.messages.map((m) => ({
      role: m.role,
      length: m.content.length,
      content: redactText(m.content),
    })),
  };
}

/** Convenience for log lines: redact, then JSON-encode without throwing. */
export function safeStringify(value: Redactable, options: RedactOptions = {}): string {
  try {
    return JSON.stringify(redactValue(value, options)) ?? "null";
  } catch {
    return '"[unserializable]"';
  }
}
