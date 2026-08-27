import type { ProvenanceClass, SourceKind } from "@/contracts/evidence";
import type { RetrievalMode } from "./snapshot";

const USER_KINDS: ReadonlySet<SourceKind> = new Set<SourceKind>(["user_document", "internal_ledger"]);

export interface ProvenanceInput {
  readonly kind: SourceKind;
  readonly retrievalMode: RetrievalMode;
}

/**
 * The UI renders these three classes differently, so the classification has to
 * be mechanical rather than a judgement call:
 *
 * - anything the user handed us is `user_supplied`, however authoritative it looks;
 * - anything WE authored is `simulated`, however realistic it looks;
 * - a verbatim capture of a real public filing stays `public_real`, because the
 *   locator lets anyone re-fetch it from the publisher and check.
 */
export function classifyProvenance(input: ProvenanceInput): ProvenanceClass {
  if (USER_KINDS.has(input.kind)) return "user_supplied";
  if (input.retrievalMode === "synthetic") return "simulated";
  return "public_real";
}

/** True when a class may back a MATERIAL claim in a delivered brief. */
export function isDeliverableForMaterialClaim(p: ProvenanceClass, allowSimulated = false): boolean {
  if (p === "simulated") return allowSimulated;
  return true;
}
