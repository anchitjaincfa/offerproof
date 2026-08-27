import {
  type AnyPgColumn,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { offerproof } from "./_schema";

export const userStatusEnum = offerproof.enum("user_status", [
  "active",
  "suspended",
  "deleted",
]);

export const magicLinkPurposeEnum = offerproof.enum("magic_link_purpose", [
  "login",
  "operator_login",
  "email_change",
]);

export const operatorRoleEnum = offerproof.enum("operator_role", [
  "reviewer",
  "admin",
]);

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const users = offerproof.table(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Lowercased, trimmed, unicode-normalized. The ONLY email column we match on. */
    emailNormalized: text("email_normalized").notNull(),
    status: userStatusEnum("status").notNull().default("active"),
    createdAt: ts("created_at").notNull().defaultNow(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [unique("users_email_normalized_key").on(t.emailNormalized)],
);

/**
 * The raw token NEVER lands here. We store a peppered SHA-256 digest, so a
 * read-only dump of this table does not hand the reader a working login link.
 */
export const magicLinkTokens = offerproof.table(
  "magic_link_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    emailNormalized: text("email_normalized").notNull(),
    /** Null until the address is claimed: a link may be issued before a user row exists. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    tokenDigest: text("token_digest").notNull(),
    purpose: magicLinkPurposeEnum("purpose").notNull().default("login"),
    /** Validated to a same-origin relative path before it is ever stored. */
    redirectPath: text("redirect_path"),
    requestedAt: ts("requested_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    consumedAt: ts("consumed_at"),
    /** Digest of the /24 (or /48) prefix, never the address itself. */
    requestIpDigest: text("request_ip_digest"),
  },
  (t) => [
    unique("magic_link_tokens_token_digest_key").on(t.tokenDigest),
    index("magic_link_tokens_email_idx").on(t.emailNormalized, t.requestedAt),
    index("magic_link_tokens_expiry_idx").on(t.expiresAt),
  ],
);

/**
 * Opaque, DB-backed sessions. No JWT: revocation must be immediate and total,
 * and a signed self-describing token cannot give us that.
 *
 * `tokenDigest` is a peppered digest of the bearer value. Leaking this table
 * does not yield a usable cookie.
 */
export const sessions = offerproof.table(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenDigest: text("token_digest").notNull(),
    /** Synchronizer CSRF token, also stored as a digest. */
    csrfDigest: text("csrf_digest").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    authenticatedAt: ts("authenticated_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    /** Sliding. Extended on activity, never past `absoluteExpiresAt`. */
    idleExpiresAt: ts("idle_expires_at").notNull(),
    /** Hard ceiling. Survives no amount of activity. */
    absoluteExpiresAt: ts("absolute_expires_at").notNull(),
    revokedAt: ts("revoked_at"),
    rotatedFromSessionId: uuid("rotated_from_session_id").references(
      (): AnyPgColumn => sessions.id,
      { onDelete: "set null" },
    ),
  },
  (t) => [
    unique("sessions_token_digest_key").on(t.tokenDigest),
    index("sessions_user_idx").on(t.userId, t.revokedAt),
    index("sessions_absolute_expiry_idx").on(t.absoluteExpiresAt),
  ],
);

/**
 * Operator authority lives HERE and is read live on every operator request.
 * It is deliberately not denormalized onto the session: a revoked grant must
 * take effect on the next request, not on the next login.
 */
export const operatorGrants = offerproof.table(
  "operator_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: operatorRoleEnum("role").notNull(),
    grantedByUserId: uuid("granted_by_user_id").references(() => users.id),
    grantedAt: ts("granted_at").notNull().defaultNow(),
    revokedAt: ts("revoked_at"),
  },
  (t) => [index("operator_grants_user_idx").on(t.userId, t.role, t.revokedAt)],
);

/**
 * Fixed-window counters. Composite PK on (namespace, keyDigest, windowStart)
 * makes the increment a single idempotent upsert with no read-modify-write race.
 */
export const rateLimitBuckets = offerproof.table(
  "rate_limit_buckets",
  {
    namespace: text("namespace").notNull(),
    keyDigest: text("key_digest").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true, mode: "date" }).notNull(),
    count: integer("count").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (t) => [
    primaryKey({
      name: "rate_limit_buckets_pkey",
      columns: [t.namespace, t.keyDigest, t.windowStart],
    }),
    index("rate_limit_buckets_expiry_idx").on(t.expiresAt),
  ],
);
