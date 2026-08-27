/**
 * Shapes for the golden offer fixtures.
 *
 * Money in expectations is written in plain dollar UNITS rather than as a Money,
 * so a fixture stays readable and does not have to be rewritten every time the
 * money representation changes. The test converts before comparing.
 *
 * Every company, person and address in these files is invented. They are test
 * inputs, not statements about any real employer.
 */

import type { ComponentKind } from "@/contracts/money";
import type {
  EquityInstrument,
  EquityTerms,
  ParsedOffer,
  VestingTranche,
} from "@/contracts/offer";

export type ExpectedComponentValue =
  | { readonly mode: "absolute"; readonly units: number }
  | { readonly mode: "percent_of_base"; readonly percentOfBase: number }
  | { readonly mode: "unknown" };

export interface ExpectedComponent {
  readonly kind: ComponentKind;
  readonly value: ExpectedComponentValue;
  /** Asserted against the component's notes when present. */
  readonly notesMatch?: RegExp;
}

export interface ExpectedVesting {
  readonly totalMonths: number;
  readonly cliffMonths: number;
  readonly acceleration: "none" | "single_trigger" | "double_trigger" | "unknown";
  readonly tranches: readonly VestingTranche[];
}

export interface ExpectedEquity {
  readonly instrument: EquityInstrument;
  readonly units: number | null;
  readonly strikeUnits: number | null;
  readonly quotedValueUnits: number | null;
  readonly quotedBasis: EquityTerms["quotedBasis"];
  readonly vesting: ExpectedVesting | null;
}

export interface ExpectedOffer {
  readonly employerName: string;
  readonly roleTitle: string;
  readonly level: string | null;
  readonly locationLabel: string | null;
  readonly workMode: ParsedOffer["workMode"];
  readonly jurisdiction: string | null;
  readonly startDate: string | null;
  readonly deadlineAt: string | null;
  readonly components: readonly ExpectedComponent[];
  readonly equity: ExpectedEquity | null;
}

export interface ExpectedField {
  readonly path: string;
  /** Dollar units for money-valued fields; the raw value otherwise. */
  readonly value: unknown;
  readonly minConfidence?: number;
  /** True when the field must carry a span pointing into the document. */
  readonly requiresSpan?: boolean;
}

export interface OfferFixture {
  readonly key: string;
  readonly label: string;
  /** What this fixture is testing, in one sentence. */
  readonly purpose: string;
  readonly rawText: string;
  readonly expectedOffer: ExpectedOffer;
  readonly expectedFields: readonly ExpectedField[];
  /**
   * Paths that MUST come back null. These are the point of the messy fixture:
   * a field the document mentions but leaves genuinely ambiguous.
   */
  readonly mustBeNull: readonly string[];
  readonly expectedFindingKeys: readonly string[];
  /**
   * Paths the parser must not merely leave blank but EXPLAIN - each one appears
   * in `unresolved` with a reason naming the ambiguity.
   */
  readonly expectedUnresolved?: readonly string[];
}
