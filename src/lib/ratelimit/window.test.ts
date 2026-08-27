import { describe, expect, it } from "vitest";
import { combine, decide, windowExpiryFor, windowStartFor, type WindowPolicy } from "./window";

const POLICY: WindowPolicy = { namespace: "test", limit: 5, windowMs: 60_000 };

describe("windowStartFor", () => {
  it("floors to an absolute epoch boundary, so concurrent callers agree", () => {
    const a = windowStartFor(new Date("2026-08-27T04:00:13.400Z"), 60_000);
    const b = windowStartFor(new Date("2026-08-27T04:00:59.999Z"), 60_000);
    expect(a.toISOString()).toBe("2026-08-27T04:00:00.000Z");
    expect(a.getTime()).toBe(b.getTime());
  });

  it("moves to the next bucket at the boundary", () => {
    const a = windowStartFor(new Date("2026-08-27T04:00:59.999Z"), 60_000);
    const b = windowStartFor(new Date("2026-08-27T04:01:00.000Z"), 60_000);
    expect(b.getTime()).toBeGreaterThan(a.getTime());
  });

  it("rejects a non-positive window rather than dividing by zero", () => {
    expect(() => windowStartFor(new Date(), 0)).toThrow(RangeError);
  });

  it("keeps rows briefly past their window for diagnostics", () => {
    const start = windowStartFor(new Date("2026-08-27T04:00:00Z"), 60_000);
    expect(windowExpiryFor(start, 60_000).getTime()).toBe(start.getTime() + 120_000);
  });
});

describe("decide", () => {
  const now = new Date("2026-08-27T04:00:30Z");

  it("permits up to and including the limit", () => {
    expect(decide(1, POLICY, now).allowed).toBe(true);
    expect(decide(5, POLICY, now).allowed).toBe(true);
    expect(decide(6, POLICY, now).allowed).toBe(false);
  });

  it("never reports a negative remaining budget", () => {
    expect(decide(99, POLICY, now).remaining).toBe(0);
  });

  it("returns a retry-after only when blocked, and at least one second", () => {
    expect(decide(3, POLICY, now).retryAfterSeconds).toBe(0);
    expect(decide(9, POLICY, now).retryAfterSeconds).toBe(30);
    const atBoundary = decide(9, POLICY, new Date("2026-08-27T04:00:59.900Z"));
    expect(atBoundary.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });
});

describe("combine", () => {
  const now = new Date("2026-08-27T04:00:30Z");
  const ip: WindowPolicy = { namespace: "ip", limit: 20, windowMs: 60_000 };
  const email: WindowPolicy = { namespace: "email", limit: 5, windowMs: 900_000 };

  it("passes only when every bucket passes", () => {
    expect(combine([decide(1, ip, now), decide(1, email, now)]).allowed).toBe(true);
  });

  it("fails when the email bucket alone is exhausted", () => {
    expect(combine([decide(1, ip, now), decide(6, email, now)]).allowed).toBe(false);
  });

  it("fails when the IP bucket alone is exhausted", () => {
    expect(combine([decide(21, ip, now), decide(1, email, now)]).allowed).toBe(false);
  });

  it("reports the longest wait, not the first failure", () => {
    const out = combine([decide(21, ip, now), decide(6, email, now)]);
    // The email window is 15 minutes wide. Advising the IP window's 30s retry
    // would just guarantee another rejection.
    expect(out.retryAfterSeconds).toBeGreaterThan(60);
  });

  it("reports the tightest remaining budget when everything passes", () => {
    expect(combine([decide(1, ip, now), decide(4, email, now)]).remaining).toBe(1);
  });

  it("refuses an empty decision set rather than defaulting to allow", () => {
    expect(() => combine([])).toThrow(RangeError);
  });
});
