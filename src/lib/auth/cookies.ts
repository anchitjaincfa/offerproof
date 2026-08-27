/**
 * Cookie construction, as pure string functions.
 *
 * Kept out of the route handlers so the exact attribute set is written once and
 * can be asserted in a test. A cookie is a security control expressed entirely
 * through attributes; getting one wrong is silent.
 */

/**
 * The `__Host-` prefix is not decoration. A browser refuses to store a
 * `__Host-` cookie unless it is Secure, has Path=/, and has NO Domain
 * attribute. That last property is the important one: without it, a subdomain
 * takeover (or any app on a sibling host) can set a cookie that our origin will
 * then accept, which is session fixation with extra steps. The prefix makes the
 * browser enforce what we would otherwise merely intend.
 */
export const SESSION_COOKIE_NAME = "__Host-offerproof_session";

/**
 * The CSRF synchronizer token. Readable by JavaScript ON PURPOSE — the client
 * has to copy it into a request header, which is the whole mechanism. It is not
 * a credential: possessing it proves nothing without the HttpOnly session
 * cookie alongside it.
 */
export const CSRF_COOKIE_NAME = "__Host-offerproof_csrf";

/** The header the client echoes the CSRF token back in. */
export const CSRF_HEADER_NAME = "x-offerproof-csrf";

export interface CookieOptions {
  readonly maxAgeSeconds: number;
  readonly httpOnly: boolean;
}

function serialize(name: string, value: string, options: CookieOptions): string {
  const parts = [
    `${name}=${value}`,
    "Path=/",
    `Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`,
    "Secure",
    // Lax rather than Strict: the magic-link callback is a top-level navigation
    // from the user's mail client, and Strict would drop the cookie on exactly
    // that request. Lax still blocks cross-site POSTs, which is the CSRF case,
    // and the synchronizer token covers what Lax does not.
    "SameSite=Lax",
  ];
  if (options.httpOnly) parts.push("HttpOnly");
  // Deliberately NO Domain attribute. See the __Host- note above; adding one
  // would make the browser reject the cookie outright.
  return parts.join("; ");
}

export function buildSessionCookie(token: string, maxAgeSeconds: number): string {
  return serialize(SESSION_COOKIE_NAME, token, { maxAgeSeconds, httpOnly: true });
}

export function buildCsrfCookie(token: string, maxAgeSeconds: number): string {
  return serialize(CSRF_COOKIE_NAME, token, { maxAgeSeconds, httpOnly: false });
}

/** Expire a cookie by overwriting it with an empty value and Max-Age=0. */
export function buildClearedCookie(name: string): string {
  const httpOnly = name === SESSION_COOKIE_NAME;
  return serialize(name, "", { maxAgeSeconds: 0, httpOnly });
}

export function buildLogoutCookies(): readonly string[] {
  return [buildClearedCookie(SESSION_COOKIE_NAME), buildClearedCookie(CSRF_COOKIE_NAME)];
}

/**
 * Minimal cookie-header parser.
 *
 * Values are returned raw. Nothing here decodes: our tokens are base64url and
 * decoding would only create a place for a smuggled `;` to matter.
 */
export function parseCookieHeader(header: string | null | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!header) return out;
  for (const pair of header.split(";")) {
    const idx = pair.indexOf("=");
    if (idx <= 0) continue;
    const name = pair.slice(0, idx).trim();
    const value = pair.slice(idx + 1).trim();
    if (name && !out.has(name)) out.set(name, value);
  }
  return out;
}

export function readSessionToken(request: Request): string | null {
  return parseCookieHeader(request.headers.get("cookie")).get(SESSION_COOKIE_NAME) ?? null;
}

export function readCsrfToken(request: Request): string | null {
  // Header first: that is the copy the CSRF check is actually about. The cookie
  // copy is only what the client reads from, and trusting it would defeat the
  // entire synchronizer pattern.
  return request.headers.get(CSRF_HEADER_NAME);
}

/**
 * Headers every authenticated or token-bearing response must carry.
 *
 * `no-store` keeps a shared cache (or the browser's back-forward cache) from
 * holding a page rendered under someone's session. `no-referrer` keeps a magic
 * link's URL from being handed to whatever the landing page loads.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
