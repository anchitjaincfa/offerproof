import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  appOrigin,
  buildMagicLinkUrl,
  buildPostLoginUrl,
  isAllowedOrigin,
  resetOriginCacheForTests,
  safeRedirectPath,
} from "./origin";
import {
  SESSION_COOKIE_NAME,
  buildClearedCookie,
  buildCsrfCookie,
  buildSessionCookie,
  parseCookieHeader,
} from "./cookies";

const CANONICAL = "https://offerproof.example";

beforeEach(() => {
  process.env.APP_ORIGIN = CANONICAL;
  resetOriginCacheForTests();
});

afterEach(() => {
  delete process.env.APP_ORIGIN;
  resetOriginCacheForTests();
});

describe("appOrigin", () => {
  it("returns the configured origin", () => {
    expect(appOrigin()).toBe(CANONICAL);
  });

  it("throws rather than guessing when unconfigured", () => {
    delete process.env.APP_ORIGIN;
    resetOriginCacheForTests();
    expect(() => appOrigin()).toThrow(/APP_ORIGIN/);
  });

  it("refuses plaintext http outside local development", () => {
    process.env.APP_ORIGIN = "http://offerproof.example";
    resetOriginCacheForTests();
    expect(() => appOrigin()).toThrow(/https/);
  });

  it("allows http on localhost", () => {
    process.env.APP_ORIGIN = "http://localhost:3000";
    resetOriginCacheForTests();
    expect(appOrigin()).toBe("http://localhost:3000");
  });

  it("strips any path from the configured value", () => {
    process.env.APP_ORIGIN = "https://offerproof.example/app/";
    resetOriginCacheForTests();
    expect(appOrigin()).toBe(CANONICAL);
  });
});

describe("A FORGED HOST NEVER REACHES A MAGIC LINK", () => {
  it("builds the link from APP_ORIGIN while a forged Host request is in flight", () => {
    // The attack: POST /api/auth/request-link with a Host the attacker controls.
    // If the link were built from the request, the victim's mail would contain a
    // real, valid token pointed at evil.example — and single-use, 15-minute
    // tokens do not help, because the attacker is the one spending it.
    const forged = new Request("https://evil.example/api/auth/request-link", {
      method: "POST",
      headers: {
        host: "evil.example",
        "x-forwarded-host": "evil.example",
        origin: "https://evil.example",
      },
    });

    const link = buildMagicLinkUrl({ token: "tok-123", redirectPath: "/engagements/abc" });

    expect(link.startsWith(`${CANONICAL}/api/auth/callback`)).toBe(true);
    expect(link).not.toContain("evil.example");
    expect(new URL(link).origin).toBe(CANONICAL);
    // The forged request object exists purely to make the point that nothing
    // read it: the builder has no parameter that could carry it.
    expect(forged.headers.get("host")).toBe("evil.example");
    expect(new URL(link).host).not.toBe(forged.headers.get("host"));
  });

  it("cannot be steered by a redirect parameter either", () => {
    const link = buildMagicLinkUrl({ token: "t", redirectPath: "//evil.example/pwn" });
    expect(new URL(link).origin).toBe(CANONICAL);
    expect(link).not.toContain("evil.example");
  });

  it("puts the token in the query string, which is why the callback 303s away", () => {
    const url = new URL(buildMagicLinkUrl({ token: "tok-123" }));
    expect(url.searchParams.get("token")).toBe("tok-123");
  });

  it("keeps the post-login destination on the canonical origin", () => {
    expect(buildPostLoginUrl("https://evil.example/x")).toBe(`${CANONICAL}/`);
    expect(buildPostLoginUrl("/engagements/1")).toBe(`${CANONICAL}/engagements/1`);
  });
});

describe("isAllowedOrigin", () => {
  it("accepts only an exact match", () => {
    expect(isAllowedOrigin(CANONICAL)).toBe(true);
    expect(isAllowedOrigin("https://offerproof.example.evil.com")).toBe(false);
    expect(isAllowedOrigin("http://offerproof.example")).toBe(false);
    expect(isAllowedOrigin(null)).toBe(false);
    expect(isAllowedOrigin("null")).toBe(false);
  });
});

describe("safeRedirectPath", () => {
  it("keeps genuine same-origin paths", () => {
    expect(safeRedirectPath("/engagements/1?tab=offer")).toBe("/engagements/1?tab=offer");
  });

  it("collapses every open-redirect shape to /", () => {
    const hostile = [
      "https://evil.example/x",
      "//evil.example/x",
      "/\\evil.example",
      "javascript:alert(1)",
      "/javascript:alert(1)",
      "data:text/html,<script>",
      "\\\\evil.example",
      "  //evil.example",
      "/\t/evil.example",
      "",
      null,
      undefined,
    ];
    for (const value of hostile) {
      expect(safeRedirectPath(value), String(value)).toBe("/");
    }
  });
});

describe("cookie attributes", () => {
  it("sets Secure, HttpOnly, SameSite=Lax, Path=/ and NO Domain on the session cookie", () => {
    const cookie = buildSessionCookie("tok", 3600);
    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=tok`);
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).not.toMatch(/Domain=/i);
  });

  it("uses the __Host- prefix, which makes the browser enforce all of that", () => {
    expect(SESSION_COOKIE_NAME.startsWith("__Host-")).toBe(true);
  });

  it("leaves the CSRF cookie readable, because the client must echo it", () => {
    const cookie = buildCsrfCookie("csrf", 3600);
    expect(cookie).not.toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).not.toMatch(/Domain=/i);
  });

  it("clears a cookie with an empty value and Max-Age=0", () => {
    const cleared = buildClearedCookie(SESSION_COOKIE_NAME);
    expect(cleared).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(cleared).toContain("Max-Age=0");
  });

  it("parses a cookie header without decoding values", () => {
    const parsed = parseCookieHeader(`${SESSION_COOKIE_NAME}=a-b_c; other=1`);
    expect(parsed.get(SESSION_COOKIE_NAME)).toBe("a-b_c");
    expect(parsed.get("other")).toBe("1");
    expect(parseCookieHeader(null).size).toBe(0);
  });
});
