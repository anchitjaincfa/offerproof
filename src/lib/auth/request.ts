import type { Db } from "@/db/client";
import { readCsrfToken, readSessionToken } from "./cookies";
import { csrfDigest, resolveSession, type ResolvedSession } from "./session";
import { appOrigin } from "./origin";
import { evaluateCsrf, type CsrfRejection, type SessionRejection } from "./policy";

/**
 * Request-level glue: cookie in, verified session out.
 *
 * Everything security-relevant is decided in policy.ts (pure) or in a single
 * atomic statement (session.ts). This file only assembles the inputs.
 */

export type AuthFailure =
  | { readonly kind: "unauthenticated"; readonly reason: SessionRejection }
  | { readonly kind: "csrf"; readonly reason: CsrfRejection };

export type AuthResult =
  | { readonly ok: true; readonly session: ResolvedSession }
  | { readonly ok: false; readonly failure: AuthFailure };

/** Authenticate only. Use for safe methods. */
export async function authenticate(
  request: Request,
  options: { readonly now?: Date; readonly db?: Db } = {},
): Promise<AuthResult> {
  const resolved = await resolveSession(readSessionToken(request), options);
  if (!resolved.ok) return { ok: false, failure: { kind: "unauthenticated", reason: resolved.reason } };
  return { ok: true, session: resolved.session };
}

/**
 * Authenticate AND verify CSRF. Use for every state-changing request.
 *
 * The order matters: the session is resolved first because the synchronizer
 * token is per-session and there is nothing to compare against without it.
 */
export async function authenticateMutation(
  request: Request,
  options: { readonly now?: Date; readonly db?: Db } = {},
): Promise<AuthResult> {
  const authed = await authenticate(request, options);
  if (!authed.ok) return authed;

  const presented = readCsrfToken(request);
  const verdict = evaluateCsrf({
    method: request.method,
    // From configuration, never from the request's own Host.
    expectedOrigin: appOrigin(),
    originHeader: request.headers.get("origin"),
    secFetchSite: request.headers.get("sec-fetch-site"),
    presentedCsrfDigest: presented ? csrfDigest(presented) : null,
    sessionCsrfDigest: authed.session.csrfDigest,
  });

  if (!verdict.ok) return { ok: false, failure: { kind: "csrf", reason: verdict.reason } };
  return authed;
}

/**
 * The client address, from the platform's forwarding header.
 *
 * Only meaningful behind a proxy that overwrites it — on Vercel it does. Used
 * for rate-limit bucketing and, digested, for the audit trail; never for
 * authorization.
 */
export function clientIp(request: Request): string | null {
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for") ??
    null
  );
}

/** A correlation id for the audit trail. Prefers the platform's own. */
export function requestId(request: Request): string {
  return (
    request.headers.get("x-vercel-id") ??
    request.headers.get("x-request-id") ??
    crypto.randomUUID()
  );
}
