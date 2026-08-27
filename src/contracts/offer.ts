import type { ComponentKind, CurrencyCode, Money } from "./money";

export type EquityInstrument = "RSU" | "ISO" | "NSO" | "options_unspecified" | "none";

export type VestingCadence = "monthly" | "quarterly" | "semiannual" | "annual" | "custom";

/**
 * One tranche of a vesting schedule: "25% at month 12", "1/48th monthly from month 13".
 * Explicit tranches are required because a boolean cannot express quarterly,
 * monthly, or genuinely backloaded (10/20/30/40) schedules — and the equity
 * engine cannot compute a vesting curve from a flag.
 */
export interface VestingTranche {
  readonly startMonth: number;
  readonly endMonth: number;
  readonly cadence: VestingCadence;
  /** Share of the TOTAL grant released across this tranche, 0..1. */
  readonly fractionOfGrant: number;
}

export interface VestingSchedule {
  readonly totalMonths: number;
  readonly cliffMonths: number;
  readonly tranches: readonly VestingTranche[];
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

/**
 * A component carries EITHER an absolute amount OR a percent of base, never both
 * and never neither. The discriminant makes the contradictory state unrepresentable.
 */
export type OfferComponentValue =
  | { readonly mode: "absolute"; readonly amount: Money }
  | { readonly mode: "percent_of_base"; readonly percentOfBase: number }
  | { readonly mode: "unknown" };

export interface OfferComponent {
  readonly kind: ComponentKind;
  readonly value: OfferComponentValue;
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

/** Field-level provenance. "Human-correctable" means nothing without knowing who set a value. */
export interface OfferField {
  readonly path: string;
  readonly value: unknown;
  readonly origin: "parser" | "user" | "default";
  readonly confidence: number | null;
  readonly passageId: string | null;
  /** Character span in the source document the value was read from. */
  readonly span: readonly [number, number] | null;
}

/** Standard 4-year monthly vest with a 1-year cliff — the most common shape. */
export const STANDARD_4Y_1Y_CLIFF: VestingSchedule = {
  totalMonths: 48,
  cliffMonths: 12,
  tranches: [
    { startMonth: 12, endMonth: 12, cadence: "annual", fractionOfGrant: 0.25 },
    { startMonth: 13, endMonth: 48, cadence: "monthly", fractionOfGrant: 0.75 },
  ],
  acceleration: "unknown",
};
