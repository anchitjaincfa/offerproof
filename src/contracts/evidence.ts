export type ProvenanceClass = "public_real" | "user_supplied" | "simulated";

export type SourceKind =
  | "sec_edgar"
  | "state_warn"
  | "bls_oews"
  | "dol_disclosure"
  | "careeronestop"
  | "gdelt"
  | "user_document"
  | "internal_ledger";

export interface SourceRef {
  readonly key: string;
  readonly kind: SourceKind;
  readonly canonicalUri: string;
  readonly publisher: string;
  readonly provenance: ProvenanceClass;
  readonly fetchedAt: string;
  readonly publishedAt: string | null;
}

/** An exact quoted span. A finding that cannot point at one does not render. */
export interface Passage {
  readonly id: string;
  readonly sourceKey: string;
  readonly exactText: string;
  readonly locator: Readonly<Record<string, string | number>>;
}

export type Severity = "critical" | "high" | "medium" | "low" | "good";

export type FindingKind =
  | "layoff_event"
  | "warn_filing"
  | "restructuring_charge"
  | "going_concern"
  | "leadership_change"
  | "funding_event"
  | "comp_datapoint"
  | "contract_clause"
  | "equity_term"
  | "leverage_signal";

export interface Finding {
  readonly key: string;
  readonly agentKey: string;
  readonly kind: FindingKind;
  readonly severity: Severity;
  readonly title: string;
  /** Stated as fact, never as conclusion. "Restructuring charge disclosed", not "unstable". */
  readonly statement: string;
  readonly confidence: number;
  readonly materiality: "material" | "contextual";
  readonly passageIds: readonly string[];
  readonly provenance: ProvenanceClass;
}

/** Agents may terminate without data. A join must treat this as TERMINAL. */
export type AgentOutcome<T> =
  | { readonly status: "ok"; readonly data: T; readonly findings: readonly Finding[] }
  | { readonly status: "no_data"; readonly reason: string }
  | { readonly status: "failed"; readonly permanent: boolean; readonly reason: string };
