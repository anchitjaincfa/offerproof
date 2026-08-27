import { describe, expect, it } from "vitest";
import type { AgentOutcome } from "@/contracts/evidence";
import {
  AGENT_REGISTRY,
  ALL_NODES,
  evaluateJoin,
  FORBIDDEN_EDGES,
  isTerminalState,
  nodesInGroup,
  readyNodes,
  stateOf,
  topoOrder,
  validateGraph,
  type NodeKey,
  type PipelineState,
} from "@/agents/registry";

describe("pipeline DAG", () => {
  it("is acyclic and internally consistent", () => {
    expect(validateGraph()).toEqual([]);
    expect(() => topoOrder()).not.toThrow();
  });

  it("orders parser before entity resolution before the fan-out", () => {
    const order = topoOrder();
    const at = (k: NodeKey) => order.indexOf(k);
    expect(at("parser")).toBeLessThan(at("entity_resolution"));
    for (const k of nodesInGroup("research")) {
      expect(at("entity_resolution")).toBeLessThan(at(k));
      expect(at(k)).toBeLessThan(at("join_research"));
    }
    expect(at("join_research")).toBeLessThan(at("strategist"));
    expect(at("strategist")).toBeLessThan(at("scripts"));
    expect(at("strategist")).toBeLessThan(at("brief"));
    expect(at("join_brief")).toBeLessThan(at("redteam"));
  });

  it("fans out to seven concurrent research agents", () => {
    expect(nodesInGroup("research")).toHaveLength(7);
    expect(new Set(nodesInGroup("research"))).toEqual(
      new Set(["comp", "company", "equity", "redline", "churn", "manager", "leverage"]),
    );
  });

  it("keeps the three edges that are NOT dependencies out of the graph", () => {
    expect(AGENT_REGISTRY.churn.dependsOn).not.toContain("company");
    expect(AGENT_REGISTRY.redline.dependsOn).not.toContain("comp");
    expect(AGENT_REGISTRY.leverage.dependsOn).not.toContain("comp");
    for (const [from, to] of FORBIDDEN_EDGES) {
      expect(AGENT_REGISTRY[from].dependsOn).not.toContain(to);
    }
  });

  it("routes every node into the red team gate", () => {
    expect(AGENT_REGISTRY.redteam.dependsOn).toEqual(["join_brief"]);
    expect(AGENT_REGISTRY.redteam.kind).toBe("gate");
  });
});

describe("join termination", () => {
  const ok = { status: "ok" as const };
  const noData = { status: "no_data" as const };
  const permanent = { status: "failed" as const, permanent: true };
  const transient = { status: "failed" as const, permanent: false };

  it("treats ok, no_data and permanent failure as terminal", () => {
    expect(isTerminalState(ok)).toBe(true);
    expect(isTerminalState(noData)).toBe(true);
    expect(isTerminalState(permanent)).toBe(true);
  });

  it("does NOT treat a transient failure or a pending node as terminal", () => {
    expect(isTerminalState(transient)).toBe(false);
    expect(isTerminalState({ status: "pending" })).toBe(false);
    expect(isTerminalState({ status: "running" })).toBe(false);
  });

  it("satisfies JOIN 1 when every branch is terminal, including no_data ones", () => {
    const state: PipelineState = {
      comp: ok,
      company: noData,
      equity: ok,
      redline: ok,
      churn: noData,
      manager: permanent,
      leverage: ok,
    };
    const join = evaluateJoin("join_research", state);
    expect(join.satisfied).toBe(true);
    expect(join.withoutData).toEqual(["company", "churn"]);
    expect(join.failedPermanently).toEqual(["manager"]);
  });

  it("does not hold the job open when a source has no data", () => {
    const allNoData: PipelineState = Object.fromEntries(
      nodesInGroup("research").map((k) => [k, noData]),
    );
    expect(evaluateJoin("join_research", allNoData).satisfied).toBe(true);
  });

  it("keeps waiting on a branch that may still retry", () => {
    const state: PipelineState = {
      comp: ok,
      company: transient,
      equity: ok,
      redline: ok,
      churn: ok,
      manager: ok,
      leverage: ok,
    };
    const join = evaluateJoin("join_research", state);
    expect(join.satisfied).toBe(false);
    expect(join.waitingOn).toEqual(["company"]);
  });

  it("maps AgentOutcome onto node state", () => {
    const outcomes: AgentOutcome<number>[] = [
      { status: "ok", data: 1, findings: [] },
      { status: "no_data", reason: "private company" },
      { status: "failed", permanent: true, reason: "gone" },
      { status: "failed", permanent: false, reason: "timeout" },
    ];
    expect(outcomes.map((o) => isTerminalState(stateOf(o)))).toEqual([true, true, true, false]);
  });

  it("schedules the research fan-out concurrently once resolution is terminal", () => {
    const ready = readyNodes({ parser: ok, entity_resolution: ok });
    expect(new Set(ready)).toEqual(new Set(nodesInGroup("research")));
  });

  it("drives a whole run to the gate with two branches carrying no data", () => {
    const state: Record<string, { status: "ok" | "no_data" | "failed"; permanent?: boolean }> = {
      parser: ok,
      entity_resolution: ok,
      comp: ok,
      company: noData,
      equity: ok,
      redline: ok,
      churn: noData,
      manager: ok,
      leverage: ok,
    };
    let guard = 0;
    while (guard < ALL_NODES.length + 5) {
      const ready = readyNodes(state as PipelineState);
      if (ready.length === 0) break;
      for (const k of ready) state[k] = state[k] ?? ok;
      guard += 1;
    }
    expect(state.redteam).toBeDefined();
    expect(isTerminalState(state.redteam as { status: "ok" })).toBe(true);
  });
});
