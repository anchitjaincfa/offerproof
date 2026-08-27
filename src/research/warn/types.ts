/**
 * WARN Act notices are PUBLIC RECORDS published by state labor departments, so
 * there is no terms-of-service exposure in using them.
 *
 * We deliberately do NOT integrate layoffs.fyi or any similar aggregator: its
 * commercial terms are not cleared, and attribution is not permission.
 */
export interface WarnNotice {
  readonly id: string;
  readonly state: UsState;
  readonly employerName: string;
  /** Set only when the state file itself names the filer's SEC identity. */
  readonly cik: string | null;
  readonly noticeDate: string;
  readonly effectiveDate: string | null;
  readonly employeesAffected: number | null;
  readonly city: string | null;
  readonly county: string | null;
  readonly closureType: "layoff" | "closure" | "unknown";
  readonly sourceUrl: string;
  /** Verbatim line from the state record. Passages quote THIS, nothing else. */
  readonly recordText: string;
}

export type UsState = "CA" | "NY" | "WA" | "TX" | "MA" | "IL" | "NJ" | "CO" | "OR" | "GA";

export interface WarnQuery {
  readonly employerName: string;
  readonly states?: readonly UsState[];
  readonly since?: string | null;
}

export type WarnAdapterAvailability =
  | { readonly status: "available" }
  | { readonly status: "unavailable"; readonly reason: string };

/**
 * One adapter per state. States publish WARN data in mutually incompatible
 * formats (XLSX, PDF, HTML tables, occasionally an API), so the interface is
 * intentionally narrow and each adapter owns its own parsing.
 */
export interface WarnAdapter {
  readonly state: UsState;
  readonly publisher: string;
  readonly canonicalUri: string;
  availability(): WarnAdapterAvailability;
  search(query: WarnQuery): Promise<readonly WarnNotice[]>;
}
