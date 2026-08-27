import { describe, expect, it } from "vitest";
import { REDACTED, isSensitiveKey, redactPrompt, redactText, redactValue, safeStringify } from ".";

describe("redactText", () => {
  it("removes email addresses", () => {
    const out = redactText("contact ada.lovelace+jobs@example.co.uk about the role");
    expect(out).not.toContain("ada.lovelace");
    expect(out).not.toContain("example.co.uk");
    expect(out).toContain(REDACTED);
  });

  it("removes several emails in one line", () => {
    const out = redactText("from a@b.com to c@d.org cc e@f.net");
    expect(out).not.toMatch(/@/);
  });

  it("removes anything token-shaped", () => {
    const cases = [
      "Bearer sk-proj-9aQ2wErTyUiOpAsDfGhJkLzXcVbNm12345",
      "cookie=__Host-offerproof_session=Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZg",
      "jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk",
      "digest 3b8f4a1c2d9e7f60a1b2c3d4e5f60718293a4b5c6d7e8f9012345678abcdef01",
    ];
    for (const c of cases) {
      const out = redactText(c);
      expect(out, c).toContain(REDACTED);
    }
  });

  it("keeps UUIDs, which are identifiers rather than secrets", () => {
    const id = "550e8400-e29b-41d4-a716-446655440000";
    expect(redactText(`engagement ${id} started`)).toContain(id);
  });

  it("removes money amounts in free text", () => {
    for (const c of ["$185,000 base", "USD 185000 base", "185,000 USD", "offered 185k"]) {
      expect(redactText(c), c).toContain(REDACTED);
    }
  });

  it("removes phone numbers but spares short numbers and ISO timestamps", () => {
    expect(redactText("call +1 415-555-0132")).toContain(REDACTED);
    expect(redactText("retry in 3 seconds")).toBe("retry in 3 seconds");
    expect(redactText("2026-08-27T04:15:00")).toContain("2026-08-27");
  });

  it("truncates pathological strings", () => {
    // The fixture must be text that SURVIVES redaction. A 50-char run of "a"
    // matches the token pattern and collapses to "[redacted]" (10 chars), which
    // is already under the cap — so nothing would be truncated and the marker
    // would never appear. Prose exercises the actual truncation path.
    const out = redactText("lorem ipsum dolor sit amet ".repeat(8), { maxStringLength: 10 });
    expect(out.length).toBeLessThan(30);
    expect(out).toContain("truncated");
  });

  it("bounds a pathological token run by redacting it, not by truncating", () => {
    // Redaction is the stronger control here: the content is gone entirely,
    // so the output is bounded without needing a truncation marker.
    const out = redactText("a".repeat(50), { maxStringLength: 10 });
    expect(out.length).toBeLessThan(30);
    expect(out).not.toContain("aaaa");
  });
});

describe("isSensitiveKey", () => {
  it("matches regardless of casing or separators", () => {
    for (const k of ["accessToken", "access_token", "ACCESS-TOKEN", "sessionCookie", "csrfDigest"]) {
      expect(isSensitiveKey(k), k).toBe(true);
    }
    expect(isSensitiveKey("engagementId")).toBe(false);
  });
});

describe("redactValue", () => {
  it("destroys sensitive keys by name even when the value looks innocuous", () => {
    const out = redactValue({ sessionToken: "abc", engagementId: "e1" }) as Record<string, unknown>;
    expect(out.sessionToken).toBe(REDACTED);
    expect(out.engagementId).toBe("e1");
  });

  it("recurses into arrays and nested objects", () => {
    const out = redactValue({ users: [{ email: "a@b.com" }, { note: "reach me at c@d.com" }] });
    expect(JSON.stringify(out)).not.toContain("a@b.com");
    expect(JSON.stringify(out)).not.toContain("c@d.com");
  });

  it("redacts bigint money rather than throwing on it", () => {
    expect(redactValue({ micros: 185_000_000_000n })).toEqual({ micros: REDACTED });
    expect(() => safeStringify({ micros: 1n })).not.toThrow();
  });

  it("keeps error frames but scrubs their message", () => {
    const err = new Error("failed parsing offer for ada@example.com at $185,000");
    const out = redactValue(err) as { message: string; name: string };
    expect(out.name).toBe("Error");
    expect(out.message).not.toContain("ada@example.com");
    expect(out.message).not.toContain("185,000");
  });

  it("stops at the depth limit instead of recursing forever", () => {
    type Nested = { next?: Nested };
    const deep: Nested = {};
    let cursor = deep;
    for (let i = 0; i < 20; i += 1) {
      cursor.next = {};
      cursor = cursor.next;
    }
    expect(() => safeStringify(deep, { maxDepth: 3 })).not.toThrow();
    expect(safeStringify(deep, { maxDepth: 3 })).toContain("depth-limit");
  });
});

describe("redactPrompt", () => {
  it("keeps shape and version, never the content", () => {
    const out = redactPrompt({
      promptVersion: "1.0.0",
      messages: [{ role: "user", content: "My offer from ada@corp.com is $185,000 base" }],
    }) as { promptVersion: string; messages: { role: string; length: number; content: string }[] };

    expect(out.promptVersion).toBe("1.0.0");
    expect(out.messages[0].role).toBe("user");
    expect(out.messages[0].length).toBeGreaterThan(0);
    expect(out.messages[0].content).not.toContain("ada@corp.com");
    expect(out.messages[0].content).not.toContain("185,000");
  });
});
