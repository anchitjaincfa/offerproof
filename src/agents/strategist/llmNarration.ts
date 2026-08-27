import type { Calculation, Claim } from "@/evidence/claim";
import { validateNumberTrace } from "@/evidence/numberTrace";
import type { VerdictNarrative } from "./narrative";

/**
 * OPTIONAL narration polish.
 *
 * There is no model key in this deployment, so this path is dead by default and
 * everything upstream is already complete without it. When a key IS present,
 * the model is allowed to rephrase — and nothing else. Its output is re-run
 * through the number-trace validator against the same calculations, and any
 * figure it introduced that the decision object does not contain causes the
 * deterministic text to be kept instead.
 *
 * A model that cannot add a number cannot fabricate one.
 */
export function hasModelKey(): boolean {
  return Boolean(process.env.AI_GATEWAY_API_KEY || process.env.ANTHROPIC_API_KEY);
}

export interface NarrationOptions {
  readonly model?: string;
  readonly signal?: AbortSignal;
}

export interface NarrationResult {
  readonly used: "deterministic" | "model";
  readonly text: string;
  readonly rejectedReason?: string;
}

function deterministicText(narrative: VerdictNarrative): string {
  return narrative.sections.map((s) => `${s.heading}\n${s.body}`).join("\n\n");
}

export async function narrateWithModel(
  narrative: VerdictNarrative,
  calculations: readonly Calculation[],
  options: NarrationOptions = {},
): Promise<NarrationResult> {
  const fallback = deterministicText(narrative);
  if (!hasModelKey()) {
    return { used: "deterministic", text: fallback, rejectedReason: "no model key configured" };
  }

  let generated: string;
  try {
    const { generateText } = await import("ai");
    const result = await generateText({
      model: options.model ?? "anthropic/claude-sonnet-4-5",
      abortSignal: options.signal,
      system:
        "Rewrite the negotiation verdict below for clarity. You MUST NOT introduce, alter, " +
        "round or restate any number, and you MUST NOT add any claim about the employer. " +
        "Keep every figure byte-identical to the input.",
      prompt: fallback,
    });
    generated = result.text;
  } catch (err) {
    return {
      used: "deterministic",
      text: fallback,
      rejectedReason: `model call failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const asClaim: Claim = {
    id: "strategist:narration",
    section: "verdict",
    text: generated,
    materiality: "material",
    passageIds: [],
    quotes: [],
    numbers: narrative.claims.flatMap((c) => c.numbers),
    provenance: "public_real",
  };
  const trace = validateNumberTrace(asClaim, calculations, []);
  if (!trace.ok) {
    return {
      used: "deterministic",
      text: fallback,
      rejectedReason: `model narration introduced untraceable figures: ${trace.untraced.join(", ")}`,
    };
  }
  return { used: "model", text: generated };
}
