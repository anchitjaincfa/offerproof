import { describe, expect, it } from "vitest";
import { encodeMoney } from "@/contracts/wire";
import { contentHash, stableStringify } from "@/db/json";
import { evaluateFence } from "./fence";
import {
  jobIdempotencyKey,
  outboxDedupeKey,
  stepIdempotencyKey,
  stepInputHash,
  usageDedupeKey,
} from "./idempotency";

const MONEY = { micros: 185_000_000_000n, currency: "USD" as const };

describe("stepInputHash", () => {
  it("is stable across key order, so a retry is recognised as the same work", () => {
    const a = stepInputHash({ employer: "Acme", level: "L5", geo: "SF" });
    const b = stepInputHash({ geo: "SF", level: "L5", employer: "Acme" });
    expect(a).toBe(b);
  });

  it("changes when the inputs actually change", () => {
    expect(stepInputHash({ level: "L5" })).not.toBe(stepInputHash({ level: "L6" }));
  });

  it("hashes bigint money instead of throwing on it", () => {
    expect(() => stepInputHash({ base: MONEY })).not.toThrow();
    expect(stepInputHash({ base: MONEY })).toBe(stepInputHash({ base: encodeMoney(MONEY) }));
  });

  it("ignores undefined members, which JSON would have dropped anyway", () => {
    expect(stableStringify({ a: 1, b: undefined })).toBe(stableStringify({ a: 1 }));
  });

  it("is a sha256 hex digest", () => {
    expect(contentHash({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("idempotency keys", () => {
  it("identifies a step by engagement, agent, inputs, and version", () => {
    const base = {
      engagementId: "e1",
      agentKey: "warn_registry",
      inputHash: "abc",
      stepVersion: "1.0.0",
    };
    expect(stepIdempotencyKey(base)).toBe(stepIdempotencyKey({ ...base }));
    expect(stepIdempotencyKey({ ...base, stepVersion: "1.1.0" })).not.toBe(
      stepIdempotencyKey(base),
    );
    expect(stepIdempotencyKey({ ...base, agentKey: "sec_filings" })).not.toBe(
      stepIdempotencyKey(base),
    );
  });

  it("collides for a re-enqueued job, which is what makes the unique index useful", () => {
    const key = { engagementId: "e1", dagVersion: "3", trigger: "intake_complete" };
    expect(jobIdempotencyKey(key)).toBe(jobIdempotencyKey({ ...key }));
    expect(jobIdempotencyKey({ ...key, trigger: "user_rerun" })).not.toBe(jobIdempotencyKey(key));
  });
});

describe("outbox dedupe", () => {
  it("PREVENTS A DOUBLE-SEND: two attempts of the same step produce one key", () => {
    // The two calls stand in for two executions of the same logical step — the
    // first worker completed the send intent and died before recording it.
    const attemptOne = outboxDedupeKey({
      kind: "email",
      engagementId: "e1",
      subject: "brief_ready",
      discriminator: 2,
    });
    const attemptTwo = outboxDedupeKey({
      kind: "email",
      engagementId: "e1",
      subject: "brief_ready",
      discriminator: 2,
    });
    expect(attemptTwo).toBe(attemptOne);
  });

  it("deliberately does NOT include the attempt number", () => {
    // Including it would give every retry a fresh key, which is precisely the
    // bug the outbox exists to prevent.
    const key = outboxDedupeKey({ kind: "email", engagementId: "e1", subject: "brief_ready" });
    expect(key).not.toMatch(/attempt/);
    expect(key).toBe("email:e1:brief_ready");
  });

  it("separates genuinely different messages", () => {
    const v1 = outboxDedupeKey({ kind: "email", engagementId: "e1", subject: "brief_ready", discriminator: 1 });
    const v2 = outboxDedupeKey({ kind: "email", engagementId: "e1", subject: "brief_ready", discriminator: 2 });
    const other = outboxDedupeKey({ kind: "email", engagementId: "e2", subject: "brief_ready", discriminator: 1 });
    expect(new Set([v1, v2, other]).size).toBe(3);
  });

  it("scopes usage to the attempt, because a second attempt really did cost more", () => {
    const a = usageDedupeKey({ stepId: "s1", attempt: 1, kind: "model_tokens" });
    const b = usageDedupeKey({ stepId: "s1", attempt: 2, kind: "model_tokens" });
    expect(a).not.toBe(b);
    expect(usageDedupeKey({ stepId: "s1", attempt: 1, kind: "model_tokens" })).toBe(a);
  });
});

/**
 * A model of a unique-constrained outbox table, standing in for
 * `ON CONFLICT (dedupe_key) DO NOTHING`.
 */
class OutboxModel {
  readonly rows = new Map<string, { kind: string; payload: unknown }>();

  enqueue(dedupeKey: string, kind: string, payload: unknown): boolean {
    if (this.rows.has(dedupeKey)) return false;
    this.rows.set(dedupeKey, { kind, payload });
    return true;
  }
}

describe("duplicate execution is idempotent", () => {
  it("a step executed twice enqueues exactly one message", () => {
    const outbox = new OutboxModel();
    const key = outboxDedupeKey({ kind: "email", engagementId: "e1", subject: "brief_ready", discriminator: 1 });

    const first = outbox.enqueue(key, "email", { to: "user" });
    const second = outbox.enqueue(key, "email", { to: "user" });

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(outbox.rows.size).toBe(1);
  });

  it("a fenced-out worker enqueues nothing at all", () => {
    // The runner performs the fenced completion and the enqueue in ONE
    // transaction: if the fence rejects, the rollback takes the intent too.
    const outbox = new OutboxModel();
    const now = new Date("2026-08-27T12:00:00Z");
    const lapsed = {
      state: "running",
      leaseToken: "T1",
      leaseUntil: new Date(now.getTime() - 1),
    };

    const won = evaluateFence(lapsed, { leaseToken: "T1", now }).ok;
    if (won) {
      outbox.enqueue(
        outboxDedupeKey({ kind: "email", engagementId: "e1", subject: "brief_ready" }),
        "email",
        {},
      );
    }

    expect(won).toBe(false);
    expect(outbox.rows.size).toBe(0);
  });
});
