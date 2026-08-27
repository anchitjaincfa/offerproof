import { describe, expect, it } from "vitest";
import { classifyFailure, computeBackoffMs, planAfterFailure } from "./retry";

const NOW = new Date("2026-08-27T12:00:00Z");

describe("classifyFailure", () => {
  it("treats transport errors as transient", () => {
    for (const code of ["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "UND_ERR_SOCKET"]) {
      const error = Object.assign(new Error("boom"), { code });
      expect(classifyFailure(error).class, code).toBe("transient");
    }
  });

  it("treats 5xx as transient and most 4xx as permanent", () => {
    expect(classifyFailure({ status: 503 }).class).toBe("transient");
    expect(classifyFailure({ status: 500 }).class).toBe("transient");
    expect(classifyFailure({ status: 404 }).class).toBe("permanent");
    expect(classifyFailure({ status: 422 }).class).toBe("permanent");
  });

  it("retries the 4xx statuses that are invitations to retry", () => {
    for (const status of [408, 425, 429]) {
      expect(classifyFailure({ status }).class, String(status)).toBe("transient");
    }
  });

  it("treats contract and validation errors as permanent", () => {
    expect(classifyFailure(new TypeError("bad shape")).class).toBe("permanent");
    expect(classifyFailure(new SyntaxError("bad json")).class).toBe("permanent");
    const zod = Object.assign(new Error("invalid"), { name: "ZodError" });
    expect(classifyFailure(zod).class).toBe("permanent");
  });

  it("treats an abort as transient", () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    expect(classifyFailure(abort).class).toBe("transient");
  });

  it("DEFAULTS TO TRANSIENT for anything it does not recognise", () => {
    // An unknown failure is more likely an outage than a contract violation,
    // and the attempt ceiling bounds the cost either way. The reverse default
    // silently drops work the customer paid for.
    expect(classifyFailure(new Error("who knows")).class).toBe("transient");
    expect(classifyFailure("a string").class).toBe("transient");
  });

  it("bounds the message, because a parser error can carry the document", () => {
    const long = new Error("x".repeat(5_000));
    expect(classifyFailure(long).message.length).toBeLessThanOrEqual(500);
  });

  it("reads a status nested under response", () => {
    expect(classifyFailure({ response: { status: 502 } }).class).toBe("transient");
  });
});

describe("computeBackoffMs", () => {
  const deterministic = (value: number) => () => value;

  it("grows exponentially", () => {
    const opts = { baseMs: 1_000, maxMs: 1_000_000, random: deterministic(0.999999) };
    const a = computeBackoffMs(1, opts);
    const b = computeBackoffMs(2, opts);
    const c = computeBackoffMs(3, opts);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });

  it("respects the ceiling", () => {
    const value = computeBackoffMs(40, { baseMs: 1_000, maxMs: 60_000, random: deterministic(0.9) });
    expect(value).toBeLessThanOrEqual(60_000);
    expect(Number.isFinite(value)).toBe(true);
  });

  it("APPLIES FULL JITTER, so a batch that failed together does not retry together", () => {
    const opts = { baseMs: 1_000, maxMs: 100_000 };
    const low = computeBackoffMs(5, { ...opts, random: deterministic(0) });
    const high = computeBackoffMs(5, { ...opts, random: deterministic(0.999) });
    expect(low).toBe(0);
    expect(high).toBeGreaterThan(0);
    // The full range is available, not just a narrow band around the mean.
    expect(high - low).toBeGreaterThan(1_000);
  });

  it("never returns a negative delay", () => {
    expect(computeBackoffMs(0, { random: deterministic(0) })).toBeGreaterThanOrEqual(0);
    expect(computeBackoffMs(-5, { random: deterministic(0.5) })).toBeGreaterThanOrEqual(0);
  });
});

describe("planAfterFailure", () => {
  const backoff = { baseMs: 1_000, maxMs: 60_000, random: () => 0.5 };

  it("does not retry a permanent failure at all", () => {
    const plan = planAfterFailure({
      attempt: 1,
      maxAttempts: 5,
      error: new TypeError("malformed offer letter"),
      now: NOW,
      backoff,
    });
    expect(plan.state).toBe("failed");
    expect(plan.retryInMs).toBe(0);
    // Five attempts at parsing a malformed document produce five identical
    // errors, five bills, and forty minutes of delay before anyone finds out.
  });

  it("schedules a retry for a transient failure with budget left", () => {
    const plan = planAfterFailure({
      attempt: 2,
      maxAttempts: 5,
      error: Object.assign(new Error("reset"), { code: "ECONNRESET" }),
      now: NOW,
      backoff,
    });
    expect(plan.state).toBe("pending");
    expect(plan.availableAt.getTime()).toBeGreaterThan(NOW.getTime());
  });

  it("dead-letters a transient failure once the attempts run out", () => {
    const plan = planAfterFailure({
      attempt: 5,
      maxAttempts: 5,
      error: { status: 503 },
      now: NOW,
      backoff,
    });
    expect(plan.state).toBe("dead");
    expect(plan.availableAt.getTime()).toBe(NOW.getTime());
  });

  it("keeps failed and dead distinct, because they call for different responses", () => {
    const permanent = planAfterFailure({
      attempt: 1,
      maxAttempts: 5,
      error: { status: 400 },
      now: NOW,
    });
    const exhausted = planAfterFailure({
      attempt: 9,
      maxAttempts: 5,
      error: { status: 503 },
      now: NOW,
    });
    expect(permanent.state).toBe("failed");
    expect(exhausted.state).toBe("dead");
  });

  it("carries the classification through for the step event log", () => {
    const plan = planAfterFailure({ attempt: 1, maxAttempts: 3, error: { status: 429 }, now: NOW });
    expect(plan.failure.code).toBe("http_429");
    expect(plan.failure.class).toBe("transient");
  });
});
