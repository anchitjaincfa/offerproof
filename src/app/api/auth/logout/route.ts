import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { recordAuditEventBestEffort } from "@/db/audit";
import { SECURITY_HEADERS, buildLogoutCookies } from "@/lib/auth/cookies";
import { authenticateMutation, requestId } from "@/lib/auth/request";
import { revokeSession } from "@/lib/auth/session";
import { redactValue } from "@/lib/redact";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Logout.
 *
 * POST only, and CSRF-checked. A GET logout is a one-pixel image away from
 * being triggered by any page on the internet — harmless-looking, and a
 * reliable way to make an application unusable.
 *
 * The response ALWAYS clears the cookies, including when the session was
 * already invalid. Logout is the one operation that must never fail in a way
 * that leaves the user still holding a cookie: from their side "log me out"
 * either worked or the browser is still authenticated, and there is no useful
 * third outcome.
 *
 * Revocation is server-side. Clearing the cookie only stops the browser from
 * sending the value; anyone who copied it would still be able to. The row is
 * what has to die.
 */

function cleared(status: number, body: unknown): NextResponse {
  const response = NextResponse.json(body, { status, headers: SECURITY_HEADERS });
  for (const cookie of buildLogoutCookies()) {
    response.headers.append("Set-Cookie", cookie);
  }
  return response;
}

export async function POST(request: Request): Promise<NextResponse> {
  const now = new Date();
  const rid = requestId(request);

  const auth = await authenticateMutation(request, { now });

  if (!auth.ok) {
    if (auth.failure.kind === "csrf") {
      // Do NOT clear cookies here. A forged cross-site request that logs the
      // user out is precisely the attack the CSRF check exists to stop, and
      // honouring it "because logout is harmless" hands it the win.
      return NextResponse.json(
        { ok: false, error: "csrf" },
        { status: 403, headers: SECURITY_HEADERS },
      );
    }
    // Already unauthenticated: nothing to revoke, but the browser may still be
    // carrying a stale cookie, so clear it and report success.
    return cleared(200, { ok: true });
  }

  try {
    await revokeSession(getDb(), auth.session.sessionId, now);
  } catch (error) {
    console.error("logout_revoke_failed", JSON.stringify(redactValue({ requestId: rid, error })));
    // The cookie is still cleared below. A revocation that failed is a
    // monitoring problem; a browser left holding a session is a security one.
  }

  await recordAuditEventBestEffort({
    requestId: rid,
    action: "logout",
    targetType: "session",
    targetId: auth.session.sessionId,
    actorUserId: auth.session.userId,
    actorSessionId: auth.session.sessionId,
    now,
  });

  return cleared(200, { ok: true });
}
