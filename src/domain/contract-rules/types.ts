import type { Severity } from "@/contracts/evidence";

export type ClauseRuleId =
  | "non_compete"
  | "ip_assignment"
  | "arbitration_class_waiver"
  | "clawback"
  | "severance"
  | "notice_period"
  | "pto_accrual_cap"
  | "relocation_repayment"
  | "exploding_offer";

export interface ClauseInput {
  readonly id: string;
  readonly text: string;
}

export interface RuleContext {
  /** Two-letter state or a jurisdiction label. Null becomes "your jurisdiction". */
  readonly state: string | null;
  /**
   * Days between receiving the offer and the stated deadline.
   *
   * Passed IN rather than computed: the domain is deterministic and never reads a
   * clock, so the caller owns "now".
   */
  readonly daysToDecide?: number | null;
}

/**
 * Where a rule matched, as a character span.
 *
 * Findings deliberately carry SPANS and pattern labels rather than quoted clause
 * text. Echoing the input would let a crafted offer letter put words in our
 * mouth — including the legal conclusions this engine is forbidden from making.
 * The caller highlights the span against the document it already holds.
 */
export interface ClauseSpan {
  readonly clauseId: string;
  readonly start: number;
  readonly end: number;
  readonly patternLabel: string;
}

export interface ClauseFinding {
  readonly ruleId: ClauseRuleId;
  readonly severity: Severity;
  readonly title: string;
  /** What the text contains, stated as an observation. Never a conclusion. */
  readonly observation: string;
  /** The negotiation move. */
  readonly whatToAsk: string;
  /** The mandated referral. This engine does not opine on how a clause is treated. */
  readonly counselNote: string;
  readonly spans: readonly ClauseSpan[];
  readonly patternLabels: readonly string[];
  /** Longest duration the rule found in the clause, in months, when one was stated. */
  readonly statedMonths: number | null;
  readonly escalations: readonly string[];
}

export interface ClauseAnalysis {
  readonly findings: readonly ClauseFinding[];
  readonly overallSeverity: Severity | null;
  readonly severityCounts: Readonly<Record<Severity, number>>;
  readonly clausesReviewed: number;
  readonly disclaimer: string;
}

export const SEVERITY_RANK: Readonly<Record<Severity, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  good: 4,
};

export const ANALYSIS_DISCLAIMER =
  "Offerproof identifies clause types and what to ask for. It states no conclusion about how any clause would " +
  "be treated by a court or a regulator, and it is not legal advice. Only a lawyer admitted in your " +
  "jurisdiction can advise you on that.";
