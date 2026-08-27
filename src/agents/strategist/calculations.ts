import type { StrategyDecision } from "@/contracts/policy";
import type { Calculation } from "@/evidence/claim";

export const ANCHOR_CALC_ID = "strategy:anchor";
export const POSTURE_CALC_ID = "strategy:posture";
export const DECISION_CALC_ID = "strategy:decision";

/**
 * Derive a calculation trace from the STRUCTURED decision.
 *
 * The strategist does not recompute anything here: each output is a field of
 * the decision object verbatim. That is exactly the property the number-trace
 * validator needs — a rendered number resolves to a decision field, so prose
 * cannot contain a figure the engine never produced.
 *
 * When the engine supplies its own richer trace, that wins; these fill the gap
 * so narration is auditable either way.
 */
export function deriveCalculations(
  decision: StrategyDecision,
  engineCalculations: readonly Calculation[] = [],
): readonly Calculation[] {
  const byId = new Map<string, Calculation>();
  for (const c of engineCalculations) byId.set(c.id, c);

  if (!byId.has(ANCHOR_CALC_ID)) {
    byId.set(ANCHOR_CALC_ID, {
      id: ANCHOR_CALC_ID,
      label: "Opening anchor and requested base",
      policyVersion: decision.policyVersion,
      inputs: {
        selectedPolicy: decision.selectedPolicy,
        lambda: decision.lambda,
        stretchAnchor: decision.stretchAnchor,
      },
      outputs: {
        openingAnchorRecurring: decision.openingAnchorRecurring,
        requestedBaseSalary: decision.requestedBaseSalary,
        lambda: decision.lambda,
      },
    });
  }

  if (!byId.has(POSTURE_CALC_ID)) {
    byId.set(POSTURE_CALC_ID, {
      id: POSTURE_CALC_ID,
      label: "Evidence quality and ask aggressiveness (kept separate)",
      policyVersion: decision.policyVersion,
      inputs: { selectedPolicy: decision.selectedPolicy },
      outputs: {
        // These two are DIFFERENT quantities and are never merged into one
        // "confidence" score: strong evidence can back a gentle ask, and a
        // bold ask can rest on thin evidence.
        evidenceConfidence: decision.evidenceConfidence,
        policyAggressiveness: decision.policyAggressiveness,
      },
    });
  }

  if (!byId.has(DECISION_CALC_ID)) {
    byId.set(DECISION_CALC_ID, {
      id: DECISION_CALC_ID,
      label: "Decision fields quoted verbatim in the narrative",
      policyVersion: decision.policyVersion,
      inputs: { verdict: decision.verdict },
      // Free-form strings the engine produced are recorded as outputs too, so
      // that any figure embedded in a rationale is traceable to the decision
      // object rather than looking like prose the narrator invented.
      outputs: {
        policyVersion: decision.policyVersion,
        verdict: decision.verdict,
        selectedPolicy: decision.selectedPolicy,
        constraintsApplied: decision.constraintsApplied.map((c) => `- ${c}`).join("\n"),
        uncertainties: decision.uncertainties.map((u) => `- ${u}`).join("\n"),
        failures: decision.failures.map((x) => `- ${x}`).join("\n"),
        askLadder: decision.askLadder
          .map((i) => `- [${i.tier}] ${i.label}: ${i.detail}`)
          .join("\n"),
      },
    });
  }

  for (const req of decision.componentRequests) {
    if (byId.has(req.calculationId)) continue;
    byId.set(req.calculationId, {
      id: req.calculationId,
      label: `${req.label} (${req.axis})`,
      policyVersion: decision.policyVersion,
      inputs: { axis: req.axis },
      outputs: { delta: req.delta, absoluteAsk: req.absoluteAsk, rationale: req.rationale, label: req.label },
    });
  }

  return [...byId.values()];
}

/** Ids the decision itself claims, plus everything we derived. */
export function calculationIdsFor(
  decision: StrategyDecision,
  calculations: readonly Calculation[],
): readonly string[] {
  return [...new Set([...decision.calculationIds, ...calculations.map((c) => c.id)])];
}
