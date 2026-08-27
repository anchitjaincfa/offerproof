import { describe, expect, it } from "vitest";
import {
  constantTimeEquals,
  ipPrefix,
  newOpaqueToken,
  normalizeEmail,
  pepperedDigest,
  sha256Hex,
} from "./crypto";

const PEPPER_A = "a".repeat(48);
const PEPPER_B = "b".repeat(48);

describe("newOpaqueToken", () => {
  it("produces 32 bytes of base64url", () => {
    const token = newOpaqueToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
  });

  it("does not repeat", () => {
    const seen = new Set(Array.from({ length: 256 }, () => newOpaqueToken()));
    expect(seen.size).toBe(256);
  });
});

describe("pepperedDigest", () => {
  it("is deterministic per pepper and different across peppers", () => {
    expect(pepperedDigest("tok", PEPPER_A)).toBe(pepperedDigest("tok", PEPPER_A));
    expect(pepperedDigest("tok", PEPPER_A)).not.toBe(pepperedDigest("tok", PEPPER_B));
  });

  it("never leaks the input", () => {
    const token = newOpaqueToken();
    const digest = pepperedDigest(token, PEPPER_A);
    expect(digest).not.toContain(token);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs from an unpeppered hash, so a precomputed table is useless", () => {
    expect(pepperedDigest("tok", PEPPER_A)).not.toBe(sha256Hex("tok"));
  });
});

describe("constantTimeEquals", () => {
  it("compares equal and unequal digests correctly", () => {
    const d = pepperedDigest("x", PEPPER_A);
    expect(constantTimeEquals(d, d)).toBe(true);
    expect(constantTimeEquals(d, pepperedDigest("y", PEPPER_A))).toBe(false);
  });

  it("returns false rather than throwing on a length mismatch", () => {
    expect(constantTimeEquals("abc", "abcd")).toBe(false);
  });
});

describe("ipPrefix", () => {
  it("truncates IPv4 to a /24", () => {
    expect(ipPrefix("203.0.113.42")).toBe("203.0.113.0/24");
  });

  it("truncates IPv6 to a /48", () => {
    expect(ipPrefix("2001:db8:abcd:0012::1")).toBe("2001:db8:abcd::/48");
  });

  it("takes only the first hop of an X-Forwarded-For chain", () => {
    expect(ipPrefix("203.0.113.42, 198.51.100.7")).toBe("203.0.113.0/24");
  });

  it("degrades to a shared bucket rather than throwing", () => {
    expect(ipPrefix(null)).toBe("unknown");
    expect(ipPrefix("")).toBe("unknown");
    expect(ipPrefix("not-an-ip")).toBe("unknown");
  });
});

describe("normalizeEmail", () => {
  it("lowercases and trims", () => {
    expect(normalizeEmail("  Ada@Example.COM ")).toBe("ada@example.com");
  });

  it("keeps plus-tags and dots, which are separate identities", () => {
    expect(normalizeEmail("ada+jobs@example.com")).toBe("ada+jobs@example.com");
    expect(normalizeEmail("a.da@example.com")).toBe("a.da@example.com");
  });
});
