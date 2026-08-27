import type { Finding } from "@/contracts/evidence";
import type { ParsedOffer } from "@/contracts/offer";
import type { StrategyDecision } from "@/contracts/policy";
import type { Calculation, Claim } from "@/evidence/claim";

/** 0 = warm, 1 = firm. A dial, not three buckets. */
export type ToneDial = number;

export type ToneBand = "warm" | "balanced" | "firm";

export function toneBand(tone: ToneDial): ToneBand {
  if (tone < 0.34) return "warm";
  if (tone < 0.67) return "balanced";
  return "firm";
}

export interface CounterEmail {
  readonly subject: string;
  readonly body: string;
  readonly tone: ToneDial;
  readonly band: ToneBand;
}

export interface PhoneScriptSection {
  readonly id: string;
  readonly heading: string;
  readonly lines: readonly string[];
}

export interface PhoneScript {
  readonly sections: readonly PhoneScriptSection[];
  readonly anchoringGuidance: readonly string[];
}

export type QuestionCategory =
  | "band_and_level"
  | "equity"
  | "bonus"
  | "process"
  | "role"
  | "stability"
  | "logistics";

export interface OfferQuestion {
  readonly id: string;
  readonly category: QuestionCategory;
  readonly text: string;
  readonly why: string;
}

export type DeflectionKey =
  | "top_of_band"
  | "not_in_my_control"
  | "we_dont_negotiate"
  | "equity_makes_up_for_it"
  | "already_an_exception"
  | "offer_expires_friday"
  | "everyone_gets_the_same"
  | "based_on_current_salary";

export interface Rebuttal {
  readonly key: DeflectionKey;
  readonly deflection: string;
  readonly read: string;
  readonly response: string;
  readonly followUp: string;
}

/** An employer fact quoted into a script, bound to the finding that supports it. */
export interface EmployerClaimRef {
  readonly findingKey: string;
  readonly text: string;
}

export interface ScriptPack {
  readonly email: CounterEmail;
  readonly phone: PhoneScript;
  readonly questions: readonly OfferQuestion[];
  readonly rebuttals: readonly Rebuttal[];
  readonly anchorText: string;
  readonly employerClaims: readonly EmployerClaimRef[];
  readonly claims: readonly Claim[];
  readonly calculations: readonly Calculation[];
}

export interface ScriptInput {
  readonly decision: StrategyDecision;
  readonly calculations: readonly Calculation[];
  readonly offer: ParsedOffer;
  readonly findings: readonly Finding[];
  readonly candidateName?: string;
  readonly recruiterName?: string;
  readonly tone?: ToneDial;
  readonly supportingPassageIds?: readonly string[];
}
