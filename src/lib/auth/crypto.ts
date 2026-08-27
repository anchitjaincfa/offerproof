import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Every secret-handling primitive in one place, so there is exactly one answer
 * to "how do we hash a bearer value" and no second, weaker one.
 *
 * Nothing here reads the environment at module scope: a missing pepper must
 * fail on the request that needs it, not on `next build`.
 */

/** 32 bytes of CSPRNG, base64url. 256 bits — brute force is not the attack. */
export function newOpaqueToken(byteLength = 32): string {
  return randomBytes(byteLength).toString("base64url");
}

/**
 * Peppered SHA-256, in its HMAC construction.
 *
 * The pepper lives in the environment, NOT the database. A read-only dump of
 * `sessions` or `magic_link_tokens` therefore yields digests an attacker cannot
 * invert or verify offline without also having compromised the app's config.
 *
 * HMAC rather than `sha256(pepper || token)` because the naive concatenation is
 * length-extendable, and there is no reason to hand that away for free.
 */
export function pepperedDigest(value: string, pepper: string): string {
  return createHmac("sha256", pepper).update(value, "utf8").digest("hex");
}

/** Unpeppered content hash, for dedupe keys and manifests. Not for secrets. */
export function sha256Hex(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Constant-time comparison of two hex digests.
 *
 * Length is compared first and non-constant-time, which is fine: digest length
 * is a fixed public constant, so it leaks nothing about the secret.
 */
export function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/* -------------------------------------------------------------------------- */
/* Environment                                                                 */
/* -------------------------------------------------------------------------- */

const MIN_PEPPER_LENGTH = 32;

function requiredSecret(name: string): string {
  const value = process.env[name];
  if (!value || value.length < MIN_PEPPER_LENGTH) {
    throw new Error(`${name} must be set and at least ${MIN_PEPPER_LENGTH} characters.`);
  }
  return value;
}

export function sessionPepper(): string {
  return requiredSecret("SESSION_PEPPER");
}

export function magicLinkPepper(): string {
  return requiredSecret("MAGIC_LINK_PEPPER");
}

/**
 * Rate-limit keys are digested too — the buckets table would otherwise hold a
 * plaintext list of every address that has ever tried to log in.
 *
 * It reuses SESSION_PEPPER rather than demanding a fourth secret; these digests
 * are lookup keys, not authenticators, so key separation by namespace prefix is
 * sufficient.
 */
export function rateLimitPepper(): string {
  return sessionPepper();
}

/* -------------------------------------------------------------------------- */
/* Address handling                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Truncate a client address to a PREFIX before it is digested.
 *
 * Limiting on the full address is trivially defeated by a residential proxy
 * pool, and storing the full address is a data-retention problem we do not
 * need. /24 for IPv4 and /48 for IPv6 is the usual compromise between blast
 * radius and evasion cost.
 */
export function ipPrefix(rawIp: string | null | undefined): string {
  if (!rawIp) return "unknown";
  const ip = rawIp.trim().split(",")[0]?.trim() ?? "";
  if (!ip) return "unknown";

  if (ip.includes(":")) {
    const groups = ip.split(":").filter((g) => g.length > 0);
    return `${groups.slice(0, 3).join(":")}::/48`;
  }
  const octets = ip.split(".");
  if (octets.length !== 4) return "unknown";
  return `${octets[0]}.${octets[1]}.${octets[2]}.0/24`;
}

/**
 * Normalize an email for storage and lookup.
 *
 * Lowercase and NFKC only. We deliberately do NOT strip Gmail-style dots or
 * `+tags`: two addresses that the mail provider happens to deliver to one
 * mailbox are still two identities, and silently merging them would let one
 * person's session reach another person's engagements.
 */
export function normalizeEmail(raw: string): string {
  return raw.trim().normalize("NFKC").toLowerCase();
}
