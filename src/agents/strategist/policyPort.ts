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
 * The engine is INJECTED rather than statically imported. That keeps the
 * dependency one-directional: `@/domain` is required to stay pure and
 * framework-free (the boundary checker forbids `src/domain` from importing
 * `@/agents`), and an agent reaching into it at module scope would make the
 * deterministic core's load order depend on the orchestration layer.
 *
 * Wiring it is one adapter in a composition module. Note the input shapes are
 * NOT identical — the engine takes `PolicyInputs` with `prefs` and its own
 * evidence type, so the adapter is where that translation belongs, and it is
 * deliberately not hidden inside either side:
 *
 *     import { decideStrategy } from "@/domain/policy";
 *     registerPolicyEngine((input) =>
 *       decideStrategy({
 *         offer: input.offer,
 *         prefs: input.preferences,
 *         evidence: toEvidenceCeilings(input.evidence),
 *       }),
 *     );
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
