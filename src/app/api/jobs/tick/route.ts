import { NextResponse } from "next/server";
import { constantTimeEquals } from "@/lib/auth/crypto";
import { SECURITY_HEADERS } from "@/lib/auth/cookies";
import { emailSender } from "@/jobs/email";
import { tick } from "@/jobs/coordinator";
import type { StepHandler } from "@/jobs/runner";
import { redactValue } from "@/lib/redact";

/**
 * The queue coordinator, driven by cron.
 *
 * `nodejs` because the whole machine depends on `node:crypto` and a real
 * Postgres driver, neither of which exists on the edge runtime.
 *
 * `maxDuration = 60` sets the ceiling; the coordinator's own budget stops
 * claiming work before it, so a tick finishes its bookkeeping rather than being
 * killed halfway through a completion. Being killed halfway would be survivable
 * — that is exactly what leases are for — but a lease that has to expire before
 * the work is retried costs a minute of a 48-hour deadline for no reason.
 */
export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Leave headroom under maxDuration for the closing bookkeeping. */
const BUDGET_MS = 45_000;

/**
 * Agent handlers are registered by the agents stream; this route only turns the
 * crank. With none registered the tick still does real work: it reaps lapsed
 * leases, promotes steps whose joins have settled, closes finished jobs, drains
 * the outbox, and expires rate-limit buckets.
 */
const HANDLERS: Readonly<Record<string, StepHandler>> = {};

/**
 * Bearer auth against CRON_SECRET, compared in constant time.
 *
 * A missing secret DENIES. The alternative — treating an unset variable as
 * "open" — turns one forgotten environment variable into an endpoint anyone can
 * use to spend our model budget.
 */
function authorized(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;

  const header = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  return constantTimeEquals(header.slice(prefix.length), expected);
}

async function handle(request: Request): Promise<NextResponse> {
  if (!authorized(request)) {
    return NextResponse.json({ ok: false }, { status: 401, headers: SECURITY_HEADERS });
  }

  const workerId = `${process.env.VERCEL_REGION ?? "local"}:${crypto.randomUUID().slice(0, 8)}`;

  try {
    const result = await tick({
      workerId,
      handlers: HANDLERS,
      // Null when RESEND_API_KEY is absent, which leaves messages `pending`
      // rather than burning their attempts against a provider we cannot reach.
      send: emailSender() ?? undefined,
      budgetMs: BUDGET_MS,
    });

    return NextResponse.json({ ok: true, workerId, ...result }, { headers: SECURITY_HEADERS });
  } catch (error) {
    console.error("tick_failed", JSON.stringify(redactValue({ workerId, error })));
    // 500 so the cron platform records a failure and retries on its schedule.
    // Nothing is lost: every claim holds a lease, and an abandoned lease is
    // reaped by the next tick.
    return NextResponse.json(
      { ok: false, error: "tick_failed" },
      { status: 500, headers: SECURITY_HEADERS },
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  return handle(request);
}

/** Vercel Cron invokes with GET. Same authorization, same work. */
export async function GET(request: Request): Promise<NextResponse> {
  return handle(request);
}
