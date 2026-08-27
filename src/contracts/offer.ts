import type { ComponentKind, CurrencyCode, Money } from "./money";

export type EquityInstrument = "RSU" | "ISO" | "NSO" | "options_unspecified" | "none";

export interface VestingSchedule {
  readonly totalMonths: number;
  readonly cliffMonths: number;
  /** Fraction vesting per period after the cliff; null when non-standard. */
  readonly backloaded: boolean;
  readonly acceleration: "none" | "single_trigger" | "double_trigger" | "unknown";
}

export interface EquityTerms {
  readonly instrument: EquityInstrument;
  readonly units: number | null;
  readonly strike: Money | null;
  /** What the EMPLOYER quoted the grant at, and on what basis. */
  readonly quotedValue: Money | null;
  readonly quotedBasis: "preferred_price" | "409a" | "public_market" | "unstated" | null;
  readonly vesting: VestingSchedule | null;
}

export interface OfferComponent {
  readonly kind: ComponentKind;
  readonly amount: Money | null;
  /** For target_bonus: the percentage of base, expressed 0..1. */
  readonly percentOfBase: number | null;
  readonly notes: string | null;
}

export interface ParsedOffer {
  readonly employerName: string;
  readonly roleTitle: string;
  readonly level: string | null;
  readonly locationLabel: string | null;
  readonly workMode: "onsite" | "hybrid" | "remote" | "unknown";
  readonly currency: CurrencyCode;
  readonly components: readonly OfferComponent[];
  readonly equity: EquityTerms | null;
  readonly startDate: string | null;
  readonly deadlineAt: string | null;
  readonly jurisdiction: string | null;
}

/** Field-level provenance. "Human-correctable" is meaningless without knowing who set a value. */
export interface OfferField {
  readonly path: string;
  readonly value: unknown;
  readonly origin: "parser" | "user" | "default";
  readonly confidence: number | null;
  readonly passageId: string | null;
}
