import { NextResponse } from "next/server";
import { recordAuditEventBestEffort } from "@/db/audit";
import {
  SECURITY_HEADERS,
  buildCsrfCookie,
  buildSessionCookie,
  readSessionToken,
} from "@/lib/auth/cookies";
import { consumeMagicLink } from "@/lib/auth/magic-link";
import { appOrigin, buildPostLoginUrl } from "@/lib/auth/origin";
import { clientIp, requestId } from "@/lib/auth/request";
import { resolveSession, sessionCookieMaxAge } from "@/lib/auth/session";
import { redactValue } from "@/lib/redact";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The magic-link callback.
 *
 * Four properties matter here, and all four are about the token sitting in the
 * URL of a page the user's browser has just loaded:
 *
 *   1. 303 TO A TOKEN-FREE URL. The token is in the query string because it had
 *      to survive an email client. It must not stay there: it would land in
 *      browser history, in the back button, in a screenshot, and in whatever
 *      analytics the landing page loads. The redirect happens immediately,
 *      before anything renders, and 303 forces the follow-up to be a GET.
 *   2. Referrer-Policy: no-referrer, so the token is not handed to any
 *      third-party resource the destination page loads.
 *   3. Cache-Control: no-store, so no shared cache holds the response.
 *   4. NOTHING logs `url.search`. Not on success, not on failure, not in an
 *      error path. A magic link in a log file is a magic link.
 */

function redirect(to: string, extraCookies: readonly string[] = []): NextResponse {
  const response = NextResponse.redirect(to, { status: 303 });
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    response.headers.set(key, value);
  }
  for (const cookie of extraCookies) {
    response.headers.append("Set-Cookie", cookie);
  }
  return response;
}

function failureRedirect(reason: string): NextResponse {
  // A token-free destination, and a coarse reason. "expired" and "already used"
  // are both useful to a real user and useless to an attacker, who already
  // knows which token they tried.
  const url = new URL("/login", appOrigin());
  url.searchParams.set("error", reason);
  return redirect(url.toString());
}

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const next = url.searchParams.get("next");
  const now = new Date();
  const rid = requestId(request);

  if (!token) return failureRedirect("link_missing");

  // A browser arriving here may already carry a session — a planted one, in the
  // fixation case. Resolve it so the login can revoke it in the same
  // transaction that issues the replacement.
  let previousSessionId: string | null = null;
  try {
    const existing = await resolveSession(readSessionToken(request), { now });
    if (existing.ok) previousSessionId = existing.session.sessionId;
  } catch {
    previousSessionId = null;
  }

  let result;
  try {
    result = await consumeMagicLink({ token, purpose: "login", previousSessionId, now });
  } catch (error) {
    // Note what is NOT in this log line: the URL, the query string, the token.
    console.error("login_callback_failed", JSON.stringify(redactValue({ requestId: rid, error })));
    return failureRedirect("unavailable");
  }

  if (!result.ok) {
    await recordAuditEventBestEffort({
      requestId: rid,
      action: "login_failed",
      targetType: "magic_link",
      after: { reason: result.reason, ip: clientIp(request) },
      now,
    });
    const reason =
      result.reason === "expired"
        ? "link_expired"
        : result.reason === "already_consumed"
          ? "link_used"
          : "link_invalid";
    return failureRedirect(reason);
  }

  const { login } = result;
  const maxAge = sessionCookieMaxAge(login.session, now);

  await recordAuditEventBestEffort({
    requestId: rid,
    action: "login_succeeded",
    targetType: "session",
    targetId: login.session.sessionId,
    actorUserId: login.userId,
    actorSessionId: login.session.sessionId,
    after: { createdUser: login.createdUser, rotatedFrom: previousSessionId },
    now,
  });

  // `next` from the query string is honoured only through the same sanitizer
  // the stored redirect went through — an open redirect on the post-login hop
  // is the classic way a trusted domain becomes a phishing launcher.
  const destination = buildPostLoginUrl(next ?? login.redirectPath);

  return redirect(destination, [
    buildSessionCookie(login.session.token, maxAge),
    buildCsrfCookie(login.session.csrfToken, maxAge),
  ]);
}
