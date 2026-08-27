import type { AgentOutcome, Finding, Passage } from "@/contracts/evidence";
import type {
  EvidenceInterval,
  NormalizedOffer,
  StrategyDecision,
  UserPreferences,
} from "@/contracts/policy";
import type { Calculation } from "@/evidence/claim";
import { calculationIdsFor, deriveCalculations } from "./calculations";
import { buildVerdictNarrative, type VerdictNarrative } from "./narrative";
import {
  getPolicyEngine,
  MISSING_POLICY_ENGINE_REASON,
  unwrapEngineOutput,
  type PolicyEngine,
  type PolicyEngineInput,
} from "./policyPort";

export const STRATEGIST_AGENT_KEY = "strategist";

export interface StrategistInput {
  readonly offer: NormalizedOffer;
  readonly preferences: UserPreferences;
  readonly evidence: EvidenceInterval | null;
  readonly findings: readonly Finding[];
  readonly passages: readonly Passage[];
}

export interface StrategistData {
  /** The engine's structured output, attached to its evidence and trace. */
  readonly decision: StrategyDecision;
  readonly calculations: readonly Calculation[];
  readonly calculationIds: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly narrative: VerdictNarrative;
}

export interface StrategistDeps {
  /** Injected; falls back to the registered engine from `policyPort`. */
  readonly policyEngine?: PolicyEngine;
}

/**
 * THE REDUCER.
 *
 * It assembles inputs, calls the deterministic policy engine, and attaches
 * evidence and calculation ids to what comes back. It performs NO negotiation
 * arithmetic of its own — the lambda math, the gap allocation and the
 * feasibility certificate all live in `@/domain/policy`, and duplicating any of
 * it here would create a second answer that could disagree with the first.
 */
export function runStrategistAgent(
  input: StrategistInput,
  deps: StrategistDeps = {},
): AgentOutcome<StrategistData> {
  const engine = deps.policyEngine ?? getPolicyEngine();
  if (!engine) {
    // Not permanent: wiring the engine makes this node runnable again.
    return { status: "failed", permanent: false, reason: MISSING_POLICY_ENGINE_REASON };
  }

  const engineInput: PolicyEngineInput = {
    offer: input.offer,
    preferences: input.preferences,
    evidence: input.evidence,
    findings: input.findings,
  };

  let decision: StrategyDecision;
  let engineCalculations: readonly Calculation[];
  try {
    const unwrapped = unwrapEngineOutput(engine(engineInput));
    decision = unwrapped.decision;
    engineCalculations = unwrapped.calculations;
  } catch (err) {
    return {
      status: "failed",
      permanent: false,
      reason: `policy engine threw: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const calculations = deriveCalculations(decision, engineCalculations);
  const calculationIds = calculationIdsFor(decision, calculations);

  // Evidence ids the decision names, PLUS the passages actually held. A claim
  // is supported by a passage, so passage ids are what the narrative cites.
  const passageIds = input.passages.map((p) => p.id);
  const evidenceIds = [...new Set([...decision.evidenceIds, ...passageIds])];

  const narrative = buildVerdictNarrative(decision, calculations, passageIds);

  const findings = input.findings;
  return {
    status: "ok",
    data: { decision, calculations, calculationIds, evidenceIds, narrative },
    findings,
  };
}

export * from "./policyPort";
export * from "./calculations";
export * from "./narrative";
export { hasModelKey, narrateWithModel } from "./llmNarration";
export { encodeStrategistData, toJson } from "./wire";
