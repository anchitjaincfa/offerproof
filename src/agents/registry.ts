import type { AgentOutcome } from "@/contracts/evidence";

export type NodeKey =
  | "parser"
  | "entity_resolution"
  | "comp"
  | "company"
  | "equity"
  | "redline"
  | "churn"
  | "manager"
  | "leverage"
  | "join_research"
  | "strategist"
  | "scripts"
  | "brief"
  | "join_brief"
  | "redteam";

export type NodeKind = "agent" | "join" | "gate";

export interface AgentNode {
  readonly key: NodeKey;
  readonly label: string;
  readonly kind: NodeKind;
  readonly dependsOn: readonly NodeKey[];
  /** Nodes sharing a group run CONCURRENTLY; the group is not an ordering. */
  readonly concurrencyGroup: string | null;
  /** True when the node works with no model key at all. */
  readonly deterministic: boolean;
  readonly note?: string;
}

/**
 * THE PIPELINE DAG.
 *
 * Shape: parser -> entity_resolution -> [seven-way research fan-out]
 *        -> JOIN 1 -> strategist -> {scripts, brief} -> JOIN 2 -> red team.
 *
 * Two things here are load-bearing and were both wrong in the first draft:
 *
 * 1. ENTITY RESOLUTION IS ITS OWN UPSTREAM NODE. If each research agent
 *    resolved the employer name itself, two of them could research two
 *    different companies and every join downstream would happily combine them.
 *
 * 2. THE FAN-OUT IS GENUINELY PARALLEL. Three edges that look intuitive are
 *    NOT dependencies, and adding them would serialise the slowest part of the
 *    run for no benefit:
 *      - leadership churn does NOT depend on company health;
 *      - contract redline does NOT depend on comp;
 *      - leverage does NOT depend on the completed benchmark.
 *    `FORBIDDEN_EDGES` keeps them out permanently.
 */
export const AGENT_REGISTRY: Readonly<Record<NodeKey, AgentNode>> = {
  parser: {
    key: "parser",
    label: "Offer parser",
    kind: "agent",
    dependsOn: [],
    concurrencyGroup: null,
    deterministic: false,
  },
  entity_resolution: {
    key: "entity_resolution",
    label: "Employer entity resolution",
    kind: "agent",
    dependsOn: ["parser"],
    concurrencyGroup: null,
    deterministic: true,
    note: "Shared upstream node: emits the ONE canonical employer id the whole run keys on.",
  },
  comp: {
    key: "comp",
    label: "Compensation benchmark",
    kind: "agent",
    dependsOn: ["parser", "entity_resolution"],
    concurrencyGroup: "research",
    deterministic: true,
  },
  company: {
    key: "company",
    label: "Company health",
    kind: "agent",
    dependsOn: ["entity_resolution"],
    concurrencyGroup: "research",
    deterministic: true,
  },
  equity: {
    key: "equity",
    label: "Equity terms",
    kind: "agent",
    dependsOn: ["parser", "entity_resolution"],
    concurrencyGroup: "research",
    deterministic: true,
  },
  redline: {
    key: "redline",
    label: "Contract redline",
    kind: "agent",
    dependsOn: ["parser"],
    concurrencyGroup: "research",
    deterministic: true,
    note: "Does NOT depend on comp: clause review is independent of the benchmark.",
  },
  churn: {
    key: "churn",
    label: "Leadership churn",
    kind: "agent",
    dependsOn: ["entity_resolution"],
    concurrencyGroup: "research",
    deterministic: true,
    note: "Does NOT depend on company health: both read filings, neither consumes the other.",
  },
  manager: {
    key: "manager",
    label: "Hiring-manager context",
    kind: "agent",
    dependsOn: ["entity_resolution"],
    concurrencyGroup: "research",
    deterministic: true,
  },
  leverage: {
    key: "leverage",
    label: "Candidate leverage",
    kind: "agent",
    dependsOn: ["parser"],
    concurrencyGroup: "research",
    deterministic: true,
    note: "Does NOT depend on the completed benchmark: leverage is a property of the situation.",
  },
  join_research: {
    key: "join_research",
    label: "JOIN 1 — research fan-in",
    kind: "join",
    dependsOn: ["comp", "company", "equity", "redline", "churn", "manager", "leverage"],
    concurrencyGroup: null,
    deterministic: true,
  },
  strategist: {
    key: "strategist",
    label: "Strategist (policy engine reducer)",
    kind: "agent",
    dependsOn: ["join_research"],
    concurrencyGroup: null,
    deterministic: true,
  },
  scripts: {
    key: "scripts",
    label: "Script writer",
    kind: "agent",
    dependsOn: ["strategist"],
    concurrencyGroup: "delivery",
    deterministic: true,
  },
  brief: {
    key: "brief",
    label: "Brief assembly",
    kind: "agent",
    dependsOn: ["strategist"],
    concurrencyGroup: "delivery",
    deterministic: true,
  },
  join_brief: {
    key: "join_brief",
    label: "JOIN 2 — delivery fan-in",
    kind: "join",
    dependsOn: ["scripts", "brief"],
    concurrencyGroup: null,
    deterministic: true,
  },
  redteam: {
    key: "redteam",
    label: "Red team delivery gate",
    kind: "gate",
    dependsOn: ["join_brief"],
    concurrencyGroup: null,
    deterministic: true,
  },
};

/** Edges that must never exist. Asserted by a unit test, not just by comment. */
export const FORBIDDEN_EDGES: readonly (readonly [NodeKey, NodeKey])[] = [
  ["churn", "company"],
  ["redline", "comp"],
  ["leverage", "comp"],
  ["company", "churn"],
];

export const ALL_NODES: readonly NodeKey[] = Object.keys(AGENT_REGISTRY) as NodeKey[];

export function nodesInGroup(group: string): readonly NodeKey[] {
  return ALL_NODES.filter((k) => AGENT_REGISTRY[k].concurrencyGroup === group);
}

// -------------------------------------------------------------- termination

export type OutcomeStatus = "ok" | "no_data" | "failed";

export interface NodeState {
  readonly status: OutcomeStatus | "pending" | "running";
  readonly permanent?: boolean;
}

/**
 * TERMINAL means "this node will not produce anything further".
 *
 * `ok` and `no_data` are both terminal, and so is a PERMANENT failure. A
 * transient failure is not: it is still eligible for retry.
 *
 * Getting this wrong is how one unavailable state WARN feed holds a paid job
 * open forever, so joins ask this question and nothing else.
 */
export function isTerminalState(state: NodeState): boolean {
  if (state.status === "ok" || state.status === "no_data") return true;
  if (state.status === "failed") return state.permanent === true;
  return false;
}

export function stateOf<T>(outcome: AgentOutcome<T>): NodeState {
  if (outcome.status === "ok") return { status: "ok" };
  if (outcome.status === "no_data") return { status: "no_data" };
  return { status: "failed", permanent: outcome.permanent };
}

export type PipelineState = Readonly<Partial<Record<NodeKey, NodeState>>>;

export interface JoinResult {
  readonly key: NodeKey;
  readonly satisfied: boolean;
  readonly waitingOn: readonly NodeKey[];
  readonly withData: readonly NodeKey[];
  readonly withoutData: readonly NodeKey[];
  readonly failedPermanently: readonly NodeKey[];
}

export function evaluateJoin(key: NodeKey, state: PipelineState): JoinResult {
  const node = AGENT_REGISTRY[key];
  const waitingOn: NodeKey[] = [];
  const withData: NodeKey[] = [];
  const withoutData: NodeKey[] = [];
  const failedPermanently: NodeKey[] = [];

  for (const dep of node.dependsOn) {
    const s = state[dep] ?? { status: "pending" as const };
    if (!isTerminalState(s)) {
      waitingOn.push(dep);
      continue;
    }
    if (s.status === "ok") withData.push(dep);
    else if (s.status === "no_data") withoutData.push(dep);
    else failedPermanently.push(dep);
  }

  return {
    key,
    satisfied: waitingOn.length === 0,
    waitingOn,
    withData,
    withoutData,
    failedPermanently,
  };
}

/** Nodes whose every dependency is terminal and which have not themselves run. */
export function readyNodes(state: PipelineState): readonly NodeKey[] {
  return ALL_NODES.filter((key) => {
    const own = state[key];
    if (own && own.status !== "pending") return false;
    return AGENT_REGISTRY[key].dependsOn.every((dep) =>
      isTerminalState(state[dep] ?? { status: "pending" }),
    );
  });
}

// -------------------------------------------------------------- graph checks

export function topoOrder(): readonly NodeKey[] {
  const indegree = new Map<NodeKey, number>();
  const dependents = new Map<NodeKey, NodeKey[]>();
  for (const key of ALL_NODES) {
    indegree.set(key, AGENT_REGISTRY[key].dependsOn.length);
    for (const dep of AGENT_REGISTRY[key].dependsOn) {
      dependents.set(dep, [...(dependents.get(dep) ?? []), key]);
    }
  }
  const queue = ALL_NODES.filter((k) => (indegree.get(k) ?? 0) === 0);
  const order: NodeKey[] = [];
  while (queue.length > 0) {
    const k = queue.shift() as NodeKey;
    order.push(k);
    for (const d of dependents.get(k) ?? []) {
      const next = (indegree.get(d) ?? 0) - 1;
      indegree.set(d, next);
      if (next === 0) queue.push(d);
    }
  }
  if (order.length !== ALL_NODES.length) throw new Error("agent registry contains a cycle");
  return order;
}

export function validateGraph(): readonly string[] {
  const problems: string[] = [];
  for (const key of ALL_NODES) {
    for (const dep of AGENT_REGISTRY[key].dependsOn) {
      if (!AGENT_REGISTRY[dep]) problems.push(`${key} depends on unknown node ${dep}`);
    }
  }
  try {
    topoOrder();
  } catch {
    problems.push("graph contains a cycle");
  }
  for (const [from, to] of FORBIDDEN_EDGES) {
    if (AGENT_REGISTRY[from]?.dependsOn.includes(to)) {
      problems.push(`forbidden edge present: ${from} -> ${to}`);
    }
  }
  const research = nodesInGroup("research");
  if (research.length !== 7) problems.push(`research fan-out should be 7 nodes, found ${research.length}`);
  for (const r of research) {
    for (const other of research) {
      if (r !== other && AGENT_REGISTRY[r].dependsOn.includes(other)) {
        problems.push(`fan-out node ${r} depends on sibling ${other}; the fan-out must be concurrent`);
      }
    }
  }
  return problems;
}
