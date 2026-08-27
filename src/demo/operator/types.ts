/**
 * Operator-console view types.
 *
 * These describe what the console SHOWS, not what the database stores. There is
 * no database wired in this deployment, so every one of these is populated from
 * an authored fixture and each surface says so on the page.
 */
import type { Money } from "@/contracts/money";
import type { ProvenanceClass, SourceKind } from "@/contracts/evidence";

/* ------------------------------------------------------------------ */
/* Engagement lifecycle                                                */
/* ------------------------------------------------------------------ */

export const ENGAGEMENT_STATES = [
  "intake",
  "researching",
  "drafted",
  "coach_review",
  "delivered",
  "negotiating",
  "closed",
] as const;

export type EngagementState = (typeof ENGAGEMENT_STATES)[number];

/** States where the 48-hour clock is still running against us. */
export const SLA_LIVE_STATES: readonly EngagementState[] = [
  "intake",
  "researching",
  "drafted",
  "coach_review",
];

export interface Engagement {
  readonly id: string;
  /** Synthetic. No real candidate is described anywhere in this console. */
  readonly candidateRef: string;
  readonly employerName: string;
  readonly roleTitle: string;
  readonly level: string | null;
  readonly locationLabel: string;
  readonly state: EngagementState;
  /** Null means nobody has picked it up — the queue must make that loud. */
  readonly operator: string | null;
  readonly startedAt: string;
  /** startedAt + 48h. The promise. */
  readonly dueAt: string;
  /** Set once the brief reached the customer; the SLA clock stops here. */
  readonly deliveredAt: string | null;
  readonly priceMicros: bigint;
  /** Minutes of coach time booked against the engagement so far. */
  readonly coachMinutes: number;
  /** Documents fetched from public sources (EDGAR, WARN registries, BLS). */
  readonly retrievalFetches: number;
  /** Pages of the offer letter put through OCR. */
  readonly ocrPages: number;
  readonly note: string | null;
}

/* ------------------------------------------------------------------ */
/* Agent runs                                                          */
/* ------------------------------------------------------------------ */

export const AGENT_KEYS = [
  "offer_parser",
  "edgar_reader",
  "warn_scanner",
  "news_scanner",
  "band_estimator",
  "equity_modeler",
  "strategist",
  "brief_writer",
  "red_team",
] as const;

export type AgentKey = (typeof AGENT_KEYS)[number];

/**
 * `no_data` is TERMINAL and LEGITIMATE — a source that has nothing to say about
 * this employer is a correct answer, not a broken step. `failed` is the only
 * outcome that means the step did not do its job.
 */
export type RunState = "queued" | "running" | "ok" | "no_data" | "failed";

export type ModelId = "claude-opus-5" | "claude-opus-4-8" | "claude-sonnet-5" | "claude-haiku-4-5";

export interface RunCitation {
  readonly passageId: string;
  readonly sourceKey: string;
  readonly sourceKind: SourceKind;
  readonly publisher: string;
  readonly canonicalUri: string;
  readonly locator: string;
  readonly publishedAt: string | null;
  readonly fetchedAt: string;
  readonly provenance: ProvenanceClass;
  /** The exact span the run recorded at the time it wrote the claim. */
  readonly storedQuote: string;
  /**
   * What the source reads at that locator on the most recent re-fetch. When it
   * differs from `storedQuote` the citation is a MISMATCH and nothing built on
   * it may ship.
   */
  readonly sourceQuote: string;
}

export interface AgentRun {
  readonly id: string;
  readonly engagementId: string;
  readonly agentKey: AgentKey;
  readonly state: RunState;
  readonly attempt: number;
  readonly maxAttempts: number;
  /** What we asked for. */
  readonly modelRequested: ModelId;
  /**
   * What the API says it actually served — `response.model`. Usually identical;
   * when a server-side fallback fires after a refusal it is NOT, and the console
   * must show the difference rather than the request we hoped was honoured.
   */
  readonly modelServed: ModelId;
  readonly servedNote: string | null;
  readonly contractVersion: string;
  readonly promptVersion: string;
  readonly policyVersion: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly tokensCached: number;
  readonly durationMs: number;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  /** Populated only when state is `no_data`. */
  readonly noDataReason: string | null;
  /** Populated only when state is `failed`. Already sanitized for display. */
  readonly error: { readonly code: string; readonly message: string; readonly permanent: boolean } | null;
  readonly citations: readonly RunCitation[];
}

/** A run with its derived, presentation-ready fields attached. */
export interface RunRow extends AgentRun {
  readonly inputHash: string;
  readonly costMicros: bigint;
}

export interface DagNode {
  readonly agentKey: AgentKey;
  readonly label: string;
  readonly col: number;
  readonly row: number;
}

/* ------------------------------------------------------------------ */
/* Brief editing and approval                                          */
/* ------------------------------------------------------------------ */

export type GateKey = "citation_coverage" | "number_trace" | "legal_language" | "quote_match";

export type GateStatus = "pass" | "fail" | "stale";

export interface Gate {
  readonly key: GateKey;
  readonly label: string;
  readonly status: GateStatus;
  /** Named, specific, and quotable back to the operator. */
  readonly detail: string;
  /** A failing blocking gate stops delivery. A failing advisory gate does not. */
  readonly blocking: boolean;
}

export type StrikeReason =
  | "unsupported_material_claim"
  | "untraceable_number"
  | "quote_mismatch"
  | "prohibited_legal_conclusion";

export interface RedTeamClaim {
  readonly id: string;
  readonly text: string;
  readonly outcome: "kept" | "struck" | "blocked";
  readonly reason: StrikeReason | null;
  readonly detail: string;
  readonly citationPassageId: string | null;
  /** Only quote_mismatch blocks delivery outright; the rest are struck and fixed. */
  readonly deliveryBlocking: boolean;
}

export interface BriefVersion {
  readonly id: string;
  readonly n: number;
  readonly label: string;
  readonly author: "agent" | "operator";
  readonly authorName: string;
  readonly createdAt: string;
  readonly lines: readonly string[];
  readonly note: string;
}

export interface BriefDossier {
  readonly engagementId: string;
  readonly versions: readonly BriefVersion[];
  /** Which version the diff shows on the left (the agent's draft). */
  readonly agentDraftId: string;
  /** Which version is current — the right-hand side of the diff. */
  readonly currentId: string;
  readonly claims: readonly RedTeamClaim[];
  readonly gates: readonly Gate[];
  /**
   * The version an approval was previously bound to, if any. If it is not the
   * current version, that approval is void.
   */
  readonly approvedVersionId: string | null;
  readonly approvedBy: string | null;
  readonly approvedAt: string | null;
  /** The mismatching citation the quote_match gate is failing on. */
  readonly mismatchCitation: RunCitation | null;
}

/* ------------------------------------------------------------------ */
/* Outcome ledger                                                      */
/* ------------------------------------------------------------------ */

/**
 * Three levels, and they must never be allowed to look alike. An unverified
 * ledger is a marketing claim; a verified one is the only asset this business
 * accumulates.
 */
export type VerificationLevel = "self_reported" | "document_supported" | "operator_verified";

export interface LedgerAxis {
  readonly axis: "A_recurring_cash" | "B_one_time_cash" | "C_equity";
  readonly label: string;
  readonly original: Money;
  readonly counterSent: Money;
  readonly employerResponse: Money | null;
  readonly finalWritten: Money | null;
}

export interface LedgerRow {
  readonly engagementId: string;
  /** The composite key's tenant half. Demo rows are structurally un-referenceable. */
  readonly tenantId: "live" | "demo";
  readonly employerName: string;
  readonly roleTitle: string;
  readonly closedAt: string;
  readonly verification: VerificationLevel;
  readonly evidenceNote: string;
  readonly axes: readonly LedgerAxis[];
  readonly outcome: "improved" | "held" | "withdrawn";
}
