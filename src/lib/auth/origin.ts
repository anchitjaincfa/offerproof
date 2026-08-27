/**
 * Canonical origin handling.
 *
 * THE RULE: every absolute URL this application generates — magic links above
 * all — is built from the configured `APP_ORIGIN`, never from the incoming
 * request.
 *
 * `Host`, `X-Forwarded-Host`, and `request.url`'s authority are all attacker-
 * controlled in the general case. The attack is concrete and cheap: POST to
 * /api/auth/request-link with `Host: evil.example`, and if the link is built
 * from that header, the victim receives a real, valid login token pointed at
 * the attacker's server. The token is single-use and short-lived, which does
 * not help at all — the attacker is the one who gets to spend it.
 *
 * There is deliberately no `originFromRequest()` in this file. A helper that
 * reads the Host header would eventually get called.
 */

const ALLOWED_PROTOCOLS = new Set(["https:", "http:"]);

let cached: { readonly raw: string; readonly origin: string } | null = null;

/**
 * The canonical origin, e.g. `https://offerproof.com`.
 *
 * Read lazily and memoized on the resolved value, so a build with no
 * `APP_ORIGIN` never throws at import time — only a request that actually needs
 * to mint a link does.
 */
export function appOrigin(): string {
  const raw = process.env.APP_ORIGIN;
  if (!raw) {
    throw new Error(
      "APP_ORIGIN is not set. Links must be built from a configured origin, " +
        "never from the request Host header.",
    );
  }
  if (cached && cached.raw === raw) return cached.origin;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`APP_ORIGIN is not a valid absolute URL: ${JSON.stringify(raw)}`);
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`APP_ORIGIN must be http or https, got ${parsed.protocol}`);
  }
  if (parsed.protocol === "http:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") {
    throw new Error("APP_ORIGIN must be https outside local development.");
  }
  cached = { raw, origin: parsed.origin };
  return parsed.origin;
}

/** True when a request's `Origin` header matches the canonical origin exactly. */
export function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  try {
    return new URL(origin).origin === appOrigin();
  } catch {
    return false;
  }
}

/**
 * Reduce an arbitrary `next=` parameter to a safe same-origin PATH.
 *
 * Open redirects turn a trusted domain into a phishing launcher, and the
 * post-login redirect is the classic place to find one. Everything that is not
 * an unambiguous same-origin path collapses to "/".
 *
 * Rejected, specifically:
 *   - absolute URLs                     (`https://evil.example/x`)
 *   - protocol-relative URLs            (`//evil.example/x`)
 *   - backslash variants some parsers normalize to `//`  (`/\evil.example`)
 *   - anything with a scheme            (`javascript:alert(1)`, `data:...`)
 *   - control characters and whitespace used to smuggle the above
 */
export function safeRedirectPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  // Strip characters a browser or proxy may ignore while a naive check does not.
  const candidate = raw.replace(/[\u0000-\u0020\u007f]/g, "");
  if (!candidate.startsWith("/")) return "/";
  if (candidate.startsWith("//")) return "/";
  if (candidate.startsWith("/\\")) return "/";
  if (/^\/[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) return "/";

  // Final proof: resolve against a throwaway base and confirm nothing escaped.
  try {
    const resolved = new URL(candidate, "https://canonical.invalid");
    if (resolved.origin !== "https://canonical.invalid") return "/";
    return `${resolved.pathname}${resolved.search}${resolved.hash}` || "/";
  } catch {
    return "/";
  }
}

/**
 * Build the magic-link URL.
 *
 * Takes no Request and reads no header. The token rides in the query string
 * because it must survive an email client, which is precisely why the callback
 * immediately 303s to a token-free URL and sets `Referrer-Policy: no-referrer`.
 */
export function buildMagicLinkUrl(input: {
  readonly token: string;
  readonly redirectPath?: string | null;
}): string {
  const url = new URL("/api/auth/callback", appOrigin());
  url.searchParams.set("token", input.token);
  const next = safeRedirectPath(input.redirectPath);
  if (next !== "/") url.searchParams.set("next", next);
  return url.toString();
}

/** The token-free destination the callback redirects to after consuming a link. */
export function buildPostLoginUrl(redirectPath: string | null | undefined): string {
  return new URL(safeRedirectPath(redirectPath), appOrigin()).toString();
}

/** Test seam: forget the memoized origin so a suite can change APP_ORIGIN. */
export function resetOriginCacheForTests(): void {
  cached = null;
}
