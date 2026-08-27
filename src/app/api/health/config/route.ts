import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public config health. Deliberately touches NO dependency — it reports whether the
 * environment is SHAPED correctly, never whether Postgres or a model is reachable.
 * (An authenticated /api/health/dependencies does the live checks.)
 *
 * It must be able to answer UNHEALTHY: a probe that always returns ok:true is not a probe.
 */
function present(key: string, min: number): boolean {
  // .trim() matters: 32 spaces would otherwise satisfy a naive length check.
  return (process.env[key] ?? "").trim().length >= min;
}

export async function GET() {
  const config = {
    database: /^postgres(ql)?:\/\/\S+/.test((process.env.DATABASE_URL ?? "").trim()),
    sessionPepper: present("SESSION_PEPPER", 32),
    magicLinkPepper: present("MAGIC_LINK_PEPPER", 32),
    appOrigin: /^https?:\/\/\S+/.test((process.env.APP_ORIGIN ?? "").trim()),
  };
  const optional = {
    email: present("RESEND_API_KEY", 10),
    cron: present("CRON_SECRET", 16),
    // Narration is optional by design: the deterministic engine and the
    // public-record evidence path both run with no model key at all.
    narration: present("AI_GATEWAY_API_KEY", 10) || present("ANTHROPIC_API_KEY", 10),
  };

  const missing = Object.entries(config).filter(([, ok]) => !ok).map(([k]) => k);
  const ok = missing.length === 0;

  return NextResponse.json(
    {
      ok,
      service: "offerproof",
      commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
      env: process.env.VERCEL_ENV ?? "development",
      mode: optional.narration ? "deterministic+narration" : "deterministic",
      config,
      optional,
      missing,
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
