import { NextResponse } from "next/server";
import { z } from "zod";
import { MAGIC_LINK_TTL_MS } from "@/lib/auth/policy";
import { SECURITY_HEADERS } from "@/lib/auth/cookies";
import { buildMagicLinkUrl, isAllowedOrigin, safeRedirectPath } from "@/lib/auth/origin";
import { issueMagicLink } from "@/lib/auth/magic-link";
import { clientIp } from "@/lib/auth/request";
import { consumeLoginLink, rateLimitHeaders } from "@/lib/ratelimit";
import { enqueue } from "@/jobs/outbox";
import { renderMagicLinkEmail } from "@/jobs/email";
import { redactValue } from "@/lib/redact";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  email: z.string().trim().pipe(z.email().max(320)),
  next: z.string().max(2048).optional(),
});

/**
 * The floor on how long this endpoint takes.
 *
 * Enumeration resistance is not just about returning the same BODY. If the
 * "address exists" path does an extra lookup and the response is 12ms slower,
 * an attacker with a list and a stopwatch has the same answer they would have
 * got from a different status code. The work here is already near-identical for
 * both cases — a link row is written either way, and the user row is created at
 * CONSUMPTION time, not here — and the floor absorbs what variance remains.
 */
const MIN_RESPONSE_MS = 400;

async function padTo(startedAt: number, minMs: number): Promise<void> {
  const remaining = minMs - (Date.now() - startedAt);
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
}

/**
 * The one response this endpoint gives.
 *
 * Identical for an address we know, an address we have never seen, and an
 * address that will never exist. The client is told a link "has been sent if
 * the address is valid" and nothing more.
 */
function accepted(headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(
    { ok: true, message: "If that address can receive mail, a sign-in link is on its way." },
    { status: 202, headers: { ...SECURITY_HEADERS, ...headers } },
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  const startedAt = Date.now();

  // There is no session yet, so there is no synchronizer token to check. The
  // Origin check still earns its place: without it any page on the internet can
  // POST here and make us mail a link to an address of its choosing, which is
  // spam sent from our domain and our reputation.
  const origin = request.headers.get("origin");
  if (origin !== null && !isAllowedOrigin(origin)) {
    await padTo(startedAt, MIN_RESPONSE_MS);
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403, headers: SECURITY_HEADERS });
  }

  const raw = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    // A malformed address is a client bug, not an account fact: rejecting it
    // reveals nothing about who has an account.
    await padTo(startedAt, MIN_RESPONSE_MS);
    return NextResponse.json(
      { ok: false, error: "invalid_email" },
      { status: 400, headers: SECURITY_HEADERS },
    );
  }

  const { email } = parsed.data;
  const redirectPath = safeRedirectPath(parsed.data.next ?? null);
  const ip = clientIp(request);

  // Both buckets — IP prefix and normalized email — are consumed before either
  // is inspected. See src/lib/ratelimit.
  const limit = await consumeLoginLink({ ip, email });
  if (!limit.allowed) {
    await padTo(startedAt, MIN_RESPONSE_MS);
    return NextResponse.json(
      { ok: false, error: "rate_limited" },
      { status: 429, headers: { ...SECURITY_HEADERS, ...rateLimitHeaders(limit) } },
    );
  }

  try {
    const issued = await issueMagicLink({ email, redirectPath, ip });

    // The link is built from APP_ORIGIN. The request's Host is never consulted;
    // see the note at the top of src/lib/auth/origin.ts for why that matters.
    const url = buildMagicLinkUrl({ token: issued.token, redirectPath: issued.redirectPath });

    // Through the OUTBOX, never inline. A synchronous call to the mail provider
    // would couple login availability to their uptime and — worse for this
    // endpoint specifically — make the response time depend on their latency,
    // which is a timing side channel we just went to some trouble to close.
    //
    // The payload does hold a live link for up to fifteen minutes. That is the
    // deliberate trade: the row is short-lived, is overwritten on delivery (see
    // markSent's clearPayload), and is no more sensitive than the mailbox the
    // link is on its way to.
    await enqueue({
      kind: "email",
      dedupeKey: `email:magic_link:${issued.tokenId}`,
      payload: renderMagicLinkEmail({
        to: issued.emailNormalized,
        url,
        expiresInMinutes: Math.round(MAGIC_LINK_TTL_MS / 60_000),
      }),
    });
  } catch (error) {
    // Even a failure returns the same 202. A 500 here that only happens for
    // known addresses would be an enumeration oracle with extra steps; the
    // operator learns about it from the log, not the attacker from the status.
    console.error("request_link_failed", JSON.stringify(redactValue({ error })));
  }

  await padTo(startedAt, MIN_RESPONSE_MS);
  return accepted(rateLimitHeaders(limit));
}
