import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Public health. Deliberately touches NO dependency: it reports whether the
// environment is SHAPED correctly, never whether Postgres or a model is reachable.
// (An authenticated /api/health/dependencies does the live checks.)
export async function GET() {
  const shaped = (k: string, min = 1) => (process.env[k] ?? "").length >= min;
  return NextResponse.json({
    ok: true,
    service: "offerproof",
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
    env: process.env.VERCEL_ENV ?? "development",
    config: {
      database: shaped("DATABASE_URL", 20),
      sessionPepper: shaped("SESSION_PEPPER", 32),
      magicLinkPepper: shaped("MAGIC_LINK_PEPPER", 32),
      email: shaped("RESEND_API_KEY", 10),
      // Narration is optional by design: the deterministic engine and the
      // public-record evidence path both run without any model key.
      narration: shaped("AI_GATEWAY_API_KEY", 10) || shaped("ANTHROPIC_API_KEY", 10),
    },
  });
}
