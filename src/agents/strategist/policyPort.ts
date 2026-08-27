import type { Finding } from "@/contracts/evidence";
import type {
  EvidenceInterval,
  NormalizedOffer,
  StrategyDecision,
  UserPreferences,
} from "@/contracts/policy";
import type { Calculation } from "@/evidence/claim";

/**
 * THE SEAM TO THE DETERMINISTIC POLICY ENGINE.
 *
 * The engine lives at `@/domain/policy` and is owned by another stream. This
 * agent does NOT reimplement any of its arithmetic — it assembles inputs,
 * invokes the engine, and attaches evidence and calculation ids to the result.
 *
 * The engine is injected rather than statically imported, so this module
 * compiles, typechecks and tests before `@/domain/policy` lands. Wiring it up
 * later is one line in a composition module:
 *
 *     import { computeStrategy } from "@/domain/policy";
 *     registerPolicyEngine(computeStrategy);
 */
export interface PolicyEngineInput {
  readonly offer: NormalizedOffer;
  readonly preferences: UserPreferences;
  readonly evidence: EvidenceInterval | null;
  readonly findings: readonly Finding[];
}

/**
 * The engine may return the bare decision, or the decision plus its own
 * calculation trace. Both are accepted so the seam does not force a change on
 * the stream that owns the engine.
 */
export type PolicyEngineOutput =
  | StrategyDecision
  | { readonly decision: StrategyDecision; readonly calculations?: readonly Calculation[] };

export type PolicyEngine = (input: PolicyEngineInput) => PolicyEngineOutput;

let registered: PolicyEngine | null = null;

export function registerPolicyEngine(engine: PolicyEngine): void {
  registered = engine;
}

export function clearPolicyEngine(): void {
  registered = null;
}

export function getPolicyEngine(): PolicyEngine | null {
  return registered;
}

export function unwrapEngineOutput(output: PolicyEngineOutput): {
  decision: StrategyDecision;
  calculations: readonly Calculation[];
} {
  if ("decision" in output) {
    return { decision: output.decision, calculations: output.calculations ?? [] };
  }
  return { decision: output, calculations: [] };
}

export const MISSING_POLICY_ENGINE_REASON =
  "No policy engine registered. The strategist orchestrates @/domain/policy; " +
  "it does not compute the ask itself, and will not guess one.";
