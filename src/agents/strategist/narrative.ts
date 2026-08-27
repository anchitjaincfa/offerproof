import type { StrategyDecision, Verdict } from "@/contracts/policy";
import { formatUSD } from "@/domain/money/money";
import type { Calculation, Claim, RenderedNumber } from "@/evidence/claim";
import { asMoney } from "@/evidence/claim";
import {
  ANCHOR_CALC_ID,
  DECISION_CALC_ID,
  EVIDENCE_INTERVAL_CALC_ID,
  POSTURE_CALC_ID,
  VERDICT_RULE_CALC_ID,
} from "./calculations";

export interface NarrativeSection {
  readonly id: string;
  readonly heading: string;
  readonly body: string;
  readonly materiality: "material" | "contextual";
}

export interface VerdictNarrative {
  readonly headline: string;
  readonly sections: readonly NarrativeSection[];
  readonly claims: readonly Claim[];
}

const VERDICT_HEADLINE: Readonly<Record<Verdict, string>> = {
  accept: "Accept as offered",
  counter: "Counter",
  counter_hard: "Counter, firmly",
  walk: "Do not proceed on these terms",
};

const VERDICT_LEAD: Readonly<Record<Verdict, string>> = {
  accept: "The offer already sits at or above what the evidence supports for this role.",
  counter: "The evidence supports a counter.",
  counter_hard: "The evidence supports a counter well above the current offer.",
  walk: "The evidence does not support proceeding on the current terms.",
};

export class NarrationTraceError extends Error {
  constructor(path: string) {
    super(`narrative: no calculation output ${path}`);
    this.name = "NarrationTraceError";
  }
}

/**
 * Narration is rendered FROM the structured decision, never alongside it.
 *
 * Nothing reaches the page except through `read()`, which returns the value and
 * simultaneously records the (calculationId, outputPath) that produced it. A
 * sentence therefore cannot contain a figure — or even a rationale string —
 * that the policy engine did not emit, because there is no way to type one in.
 */
export function buildVerdictNarrative(
  decision: StrategyDecision,
  calculations: readonly Calculation[],
  supportingPassageIds: readonly string[],
): VerdictNarrative {
  const byId = new Map(calculations.map((c) => [c.id, c]));
  const recorded: RenderedNumber[] = [];

  function read(calculationId: string, outputPath: string): string {
    const calc = byId.get(calculationId);
    const value = calc?.outputs[outputPath];
    if (value === undefined) throw new NarrationTraceError(`${calculationId}.${outputPath}`);
    const m = asMoney(value);
    const rendered = m ? formatUSD(m) : String(value);
    recorded.push({ rendered, calculationId, outputPath });
    return rendered;
  }

  const sections: NarrativeSection[] = [];

  const anchorText = read(ANCHOR_CALC_ID, "openingAnchorRecurring");
  const baseText = read(ANCHOR_CALC_ID, "requestedBaseSalary");
  const policyName = read(DECISION_CALC_ID, "selectedPolicy");
  const policyVersion = read(DECISION_CALC_ID, "policyVersion");

  // A verdict the product cannot NAME is a verdict it cannot defend, so the rule
  // is rendered with the verdict rather than kept in an internal field.
  const ruleName = read(VERDICT_RULE_CALC_ID, "ruleName");
  const ruleExplanation = read(VERDICT_RULE_CALC_ID, "explanation");

  sections.push({
    id: "verdict",
    heading: VERDICT_HEADLINE[decision.verdict],
    materiality: "material",
    body:
      `${VERDICT_LEAD[decision.verdict]} Opening anchor on recurring cash: ${anchorText}. ` +
      `Base salary to request: ${baseText}. Policy: ${policyName} (policy version ${policyVersion}). ` +
      `Rule applied: ${ruleName}. ${ruleExplanation}`,
  });

  if (decision.evidenceInterval) {
    sections.push({
      id: "band",
      heading: "The band this was reasoned against",
      materiality: "material",
      body:
        // Spelled out rather than written as "25th"/"75th": a bare numeral in
        // prose is indistinguishable from a quantity to the trace validator.
        `Lower quartile ${read(EVIDENCE_INTERVAL_CALC_ID, "p25")}, ` +
        `median ${read(EVIDENCE_INTERVAL_CALC_ID, "p50")}, ` +
        `upper quartile ${read(EVIDENCE_INTERVAL_CALC_ID, "p75")}, ` +
        `from ${read(EVIDENCE_INTERVAL_CALC_ID, "n")} observations ` +
        `at a role-mapping confidence of ${read(EVIDENCE_INTERVAL_CALC_ID, "mappingConfidence")}.`,
    });
  }

  if (decision.componentRequests.length > 0) {
    const lines = decision.componentRequests.map((req) => {
      const label = read(req.calculationId, "label");
      const ask = read(req.calculationId, "absoluteAsk");
      const delta = read(req.calculationId, "delta");
      const rationale = read(req.calculationId, "rationale");
      // The unit is stated alongside the figure. "Ask $196,000" is ambiguous
      // between base salary and expected recurring cash; "$196,000 of base
      // salary" is not.
      const unitLabel = read(req.calculationId, "unitLabel");
      return `- ${label}: ask ${ask} of ${unitLabel} (an increase of ${delta}). ${rationale}`;
    });
    sections.push({
      id: "components",
      heading: "What to ask for, by component",
      materiality: "material",
      body: lines.join("\n"),
    });
  }

  if (decision.askLadder.length > 0) {
    sections.push({
      id: "ladder",
      heading: "Ask ladder",
      materiality: "contextual",
      body: read(DECISION_CALC_ID, "askLadder"),
    });
  }

  sections.push({
    id: "posture",
    heading: "Posture",
    materiality: "contextual",
    body:
      `Evidence confidence ${read(POSTURE_CALC_ID, "evidenceConfidence")}; ` +
      `ask aggressiveness ${read(POSTURE_CALC_ID, "policyAggressiveness")}. ` +
      "These are separate measures: how well the evidence maps to this role is a different question from how hard the ask is.",
  });

  if (decision.constraintsApplied.length > 0) {
    sections.push({
      id: "constraints",
      heading: "Constraints applied",
      materiality: "contextual",
      body: read(DECISION_CALC_ID, "constraintsApplied"),
    });
  }

  if (decision.uncertainties.length > 0) {
    sections.push({
      id: "uncertainties",
      heading: "What we are not sure about",
      materiality: "contextual",
      body: read(DECISION_CALC_ID, "uncertainties"),
    });
  }

  if (decision.failures.length > 0) {
    sections.push({
      id: "failures",
      heading: "Where the policy engine could not reach a supported answer",
      materiality: "material",
      body: read(DECISION_CALC_ID, "failures"),
    });
  }

  const claims: Claim[] = sections.map((section) => {
    const text = `${section.heading}. ${section.body}`;
    return {
      id: `strategist:${section.id}`,
      section: section.id === "verdict" ? "verdict" : "ask",
      text,
      materiality: section.materiality,
      passageIds: [...supportingPassageIds],
      quotes: [],
      numbers: dedupe(recorded.filter((n) => text.includes(n.rendered))),
      provenance: "public_real",
    };
  });

  return { headline: VERDICT_HEADLINE[decision.verdict], sections, claims };
}

function dedupe(numbers: readonly RenderedNumber[]): readonly RenderedNumber[] {
  const seen = new Set<string>();
  const out: RenderedNumber[] = [];
  for (const n of numbers) {
    const k = `${n.calculationId}|${n.outputPath}|${n.rendered}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(n);
  }
  return out;
}
