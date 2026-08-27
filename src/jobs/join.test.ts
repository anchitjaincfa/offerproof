import { describe, expect, it } from "vitest";
import type { AgentOutcome } from "@/contracts/evidence";
import {
  evaluateJobCompletion,
  evaluateJoin,
  isTerminal,
  producedData,
  stateForOutcome,
  type DependencyView,
  type StepState,
} from "./join";

function dep(
  agentKey: string,
  state: StepState,
  kind: "required" | "optional" = "required",
): DependencyView {
  return { stepId: `step-${agentKey}`, agentKey, state, kind };
}

describe("terminality", () => {
  it("treats no_data as TERMINAL", () => {
    // The whole point: an empty registry must not hold the job. "This source
    // had nothing" is an answer, and one the brief is expected to be able to
    // state out loud.
    expect(isTerminal("no_data")).toBe(true);
    expect(producedData("no_data")).toBe(false);
  });

  it("treats a typed permanent failure as TERMINAL", () => {
    expect(isTerminal("failed")).toBe(true);
    expect(isTerminal("dead")).toBe(true);
  });

  it("does not treat work still in flight as terminal", () => {
    for (const state of ["pending", "ready", "running"] as StepState[]) {
      expect(isTerminal(state), state).toBe(false);
    }
  });

  it("counts only succeeded as having produced data", () => {
    expect(producedData("succeeded")).toBe(true);
    for (const state of ["no_data", "failed", "dead", "skipped", "cancelled"] as StepState[]) {
      expect(producedData(state), state).toBe(false);
    }
  });
});

describe("stateForOutcome", () => {
  it("maps the contract's AgentOutcome onto step states", () => {
    const ok: AgentOutcome<number> = { status: "ok", data: 1, findings: [] };
    expect(stateForOutcome(ok)).toBe("succeeded");
    expect(stateForOutcome({ status: "no_data", reason: "registry empty" })).toBe("no_data");
    expect(stateForOutcome({ status: "failed", permanent: true, reason: "bad schema" })).toBe(
      "failed",
    );
  });

  it("sends a transient failure back to the queue rather than marking it terminal", () => {
    expect(stateForOutcome({ status: "failed", permanent: false, reason: "timeout" })).toBe(
      "pending",
    );
  });
});

describe("evaluateJoin", () => {
  it("runs a step with no dependencies", () => {
    expect(evaluateJoin([])).toEqual({ kind: "ready", degraded: [] });
  });

  it("waits while any dependency can still change", () => {
    const verdict = evaluateJoin([dep("sec", "succeeded"), dep("warn", "running")]);
    expect(verdict).toEqual({ kind: "waiting", blockedBy: ["warn"] });
  });

  it("DOES NOT WAIT on a source that returned no_data", () => {
    const verdict = evaluateJoin([dep("sec", "succeeded"), dep("warn", "no_data")]);
    expect(verdict.kind).toBe("ready");
    if (verdict.kind === "ready") expect(verdict.degraded).toEqual(["warn"]);
  });

  it("DOES NOT WAIT on a permanently failed source", () => {
    const verdict = evaluateJoin([dep("sec", "succeeded"), dep("warn", "failed")]);
    expect(verdict.kind).toBe("ready");
  });

  it("does not wait on a dead-lettered source either", () => {
    expect(evaluateJoin([dep("sec", "succeeded"), dep("warn", "dead")]).kind).toBe("ready");
  });

  it("marks the join unsatisfiable when every required input came back empty", () => {
    // Running here would spend a model call to conclude nothing. `skipped` is
    // terminal, so the DAG drains instead of hanging.
    const verdict = evaluateJoin([dep("sec", "no_data"), dep("warn", "failed")]);
    expect(verdict.kind).toBe("unsatisfiable");
  });

  it("still runs when an OPTIONAL input is the only empty one", () => {
    const verdict = evaluateJoin([dep("sec", "succeeded"), dep("news", "no_data", "optional")]);
    expect(verdict.kind).toBe("ready");
    // An optional absence is not a degradation worth narrating.
    if (verdict.kind === "ready") expect(verdict.degraded).toEqual([]);
  });

  it("a succeeding OPTIONAL input does not rescue an otherwise empty required set", () => {
    const verdict = evaluateJoin([dep("sec", "no_data"), dep("news", "succeeded", "optional")]);
    expect(verdict.kind).toBe("unsatisfiable");
  });

  it("cancellation beats everything", () => {
    expect(evaluateJoin([dep("sec", "running"), dep("warn", "cancelled")])).toEqual({
      kind: "cancelled",
    });
  });

  it("one unavailable source cannot hold a job forever", () => {
    // The regression this file exists for. Loop the join as the coordinator
    // would: with no_data terminal it settles, and it settles on the first pass.
    let verdict = evaluateJoin([dep("sec", "running"), dep("warn", "no_data")]);
    expect(verdict.kind).toBe("waiting");
    verdict = evaluateJoin([dep("sec", "succeeded"), dep("warn", "no_data")]);
    expect(verdict.kind).toBe("ready");
  });
});

describe("evaluateJobCompletion", () => {
  it("stays open while any step is live", () => {
    expect(evaluateJobCompletion(["succeeded", "running"])).toEqual({
      done: false,
      state: "running",
    });
  });

  it("succeeds when everything settled and something was usable", () => {
    expect(evaluateJobCompletion(["succeeded", "no_data"])).toEqual({
      done: true,
      state: "succeeded",
    });
  });

  it("SUCCEEDS when every step honestly returned no_data", () => {
    // The public record being silent is a finding, not an incident. Marking
    // this a job failure would page someone over a fact.
    expect(evaluateJobCompletion(["no_data", "no_data"])).toEqual({
      done: true,
      state: "succeeded",
    });
  });

  it("fails when everything terminal was an actual failure", () => {
    expect(evaluateJobCompletion(["failed", "dead"])).toEqual({ done: true, state: "failed" });
  });

  it("propagates cancellation", () => {
    expect(evaluateJobCompletion(["succeeded", "cancelled"])).toEqual({
      done: true,
      state: "cancelled",
    });
  });

  it("treats a job with no steps as done", () => {
    expect(evaluateJobCompletion([])).toEqual({ done: true, state: "succeeded" });
  });
});
