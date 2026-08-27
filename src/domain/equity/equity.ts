import type { Money } from "@/contracts/money";
import type { EquityTerms, VestingCadence, VestingSchedule, VestingTranche } from "@/contracts/offer";
import { ZERO, add, atLeastZero, divideBy as dividedByRate, formatUSD, money, scale, sub, toUnits } from "@/domain/money/money";
import { perCount, timesCount } from "@/domain/quantity/count";
import type { FilingStatus } from "@/domain/tax/types";
import {
  type Assumption,
  DEFAULT_SCENARIOS,
  type NpvInputs,
  type ScenarioName,
  type Valued,
  valued,
} from "./types";

/**
 * The observed band between a last preferred round price and the 409A common
 * price that follows it. A 409A appraisal discounts common for the liquidation
 * preference, the participation and the control rights that preferred carries
 * and common does not. Anything outside this band is worth a question.
 */
export const TYPICAL_409A_DISCOUNT = { min: 0.1, max: 0.3 } as const;

export interface BasisGap {
  /** 1 - (409A / preferred). 0.25 means the 409A sits 25% below preferred. */
  readonly discountFraction: number;
  readonly gapPerShare: Money;
  readonly withinTypicalBand: boolean;
  /** What the same grant is "worth" on each basis. The difference IS the finding. */
  readonly valueAtPreferred: Money;
  readonly valueAt409A: Money;
  readonly headlineOverstatement: Money;
}

/**
 * Make the preferred-vs-409A gap explicit. This is the single most valuable
 * sentence this product says about equity: the headline number in the offer
 * letter is usually the preferred price, and common stock is not preferred.
 */
export function valuationBasisGap(args: {
  preferredPricePerShare: Money;
  fourOhNineAPerShare: Money;
  units: number;
}): Valued<BasisGap> {
  const { preferredPricePerShare, fourOhNineAPerShare, units } = args;
  const pref = toUnits(preferredPricePerShare);
  if (pref <= 0) throw new RangeError("valuationBasisGap(): preferred price must be positive");
  const discountFraction = 1 - toUnits(fourOhNineAPerShare) / pref;
  const valueAtPreferred = timesCount(preferredPricePerShare, units);
  const valueAt409A = timesCount(fourOhNineAPerShare, units);

  const withinTypicalBand =
    discountFraction >= TYPICAL_409A_DISCOUNT.min && discountFraction <= TYPICAL_409A_DISCOUNT.max;

  const caveats: string[] = [];
  if (discountFraction < 0) {
    caveats.push(
      "The 409A price is ABOVE the last preferred price. That is unusual and usually means the two figures " +
        "are from different dates or different share classes. Confirm both before relying on either.",
    );
  } else if (!withinTypicalBand) {
    caveats.push(
      `A ${(discountFraction * 100).toFixed(1)}% discount sits outside the usual ` +
        `${TYPICAL_409A_DISCOUNT.min * 100}-${TYPICAL_409A_DISCOUNT.max * 100}% band. Ask when the 409A was struck ` +
        "and whether a round has closed since.",
    );
  }

  return valued(
    {
      discountFraction,
      gapPerShare: sub(preferredPricePerShare, fourOhNineAPerShare),
      withinTypicalBand,
      valueAtPreferred,
      valueAt409A,
      headlineOverstatement: sub(valueAtPreferred, valueAt409A),
    },
    [
      { key: "preferred_price_per_share", value: formatUSD(preferredPricePerShare), why: "The price of the last priced round." },
      { key: "409a_price_per_share", value: formatUSD(fourOhNineAPerShare), why: "The appraised fair value of COMMON stock." },
      { key: "units", value: units.toLocaleString("en-US"), why: "Units in the grant as written." },
    ],
    caveats,
  );
}

/** Illustrative only: what a 409A might look like given a preferred price. */
export function impliedFourOhNineA(
  preferredPricePerShare: Money,
  discountFraction = 0.25,
): Valued<Money> {
  return valued(
    scale(preferredPricePerShare, Math.max(0, 1 - discountFraction)),
    [
      { key: "assumed_discount", value: `${(discountFraction * 100).toFixed(0)}%`, why: "Midpoint of the usual band." },
    ],
    [
      "This is an ILLUSTRATION, not a valuation. It is not a substitute for the company's actual 409A and must " +
        "never be presented as the grant's value.",
    ],
  );
}

/** How far a schedule's tranche fractions may miss 1.0 before it is rejected. */
export const VESTING_FRACTION_TOLERANCE = 1e-6;

const CADENCE_STEP_MONTHS: Readonly<Record<VestingCadence, number>> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
  custom: 0,
};

/**
 * Reject a schedule whose tranches do not release the whole grant.
 *
 * Fractions that sum to 0.9 mean a tenth of the grant vests nowhere, and
 * fractions that sum to 1.1 mean we would value units that do not exist. Both
 * are parse failures, and both must surface as an error rather than as a
 * confidently wrong NPV.
 */
export function validateVestingSchedule(v: VestingSchedule): void {
  if (v.totalMonths <= 0) throw new RangeError("vesting: totalMonths must be positive");
  if (v.cliffMonths < 0) throw new RangeError("vesting: cliffMonths must not be negative");
  if (v.cliffMonths > v.totalMonths) throw new RangeError("vesting: cliff outstays the schedule");
  if (v.tranches.length === 0) throw new RangeError("vesting: schedule has no tranches");

  let total = 0;
  for (const t of v.tranches) {
    if (t.startMonth < 1) throw new RangeError("vesting: tranche startMonth must be at least 1");
    if (t.endMonth < t.startMonth) throw new RangeError("vesting: tranche ends before it starts");
    if (t.endMonth > v.totalMonths) throw new RangeError("vesting: tranche runs past totalMonths");
    if (!Number.isFinite(t.fractionOfGrant) || t.fractionOfGrant < 0) {
      throw new RangeError("vesting: tranche fractionOfGrant must be a non-negative number");
    }
    total += t.fractionOfGrant;
  }
  if (Math.abs(total - 1) > VESTING_FRACTION_TOLERANCE) {
    throw new RangeError(
      `vesting: tranche fractions sum to ${total}, not 1. The schedule does not release the whole grant.`,
    );
  }
}

/** The months on which a tranche actually releases units. */
function releaseMonths(t: VestingTranche): readonly number[] {
  const step = CADENCE_STEP_MONTHS[t.cadence];
  // "custom" carries no cadence we can expand, so the whole tranche is treated as
  // landing at its end month. That is the conservative reading: later, not earlier.
  if (step === 0) return [t.endMonth];
  const out: number[] = [];
  for (let m = t.startMonth; m <= t.endMonth; m += step) out.push(m);
  return out.length > 0 ? out : [t.endMonth];
}

/**
 * Fraction of the grant released in each month, index 0 being month 1.
 *
 * Anything a tranche would release before the cliff is DEFERRED to the cliff
 * month rather than dropped: a cliff delays vesting, it does not cancel it.
 */
export function monthlyVesting(v: VestingSchedule): Valued<readonly number[]> {
  validateVestingSchedule(v);
  const months = new Array<number>(v.totalMonths).fill(0);

  for (const t of v.tranches) {
    const releases = releaseMonths(t);
    const per = t.fractionOfGrant / releases.length;
    for (const m of releases) {
      const index = Math.min(Math.max(m, 1), v.totalMonths) - 1;
      months[index] = months[index]! + per;
    }
  }

  const caveats: string[] = [];
  if (v.cliffMonths > 0) {
    let deferred = 0;
    for (let i = 0; i < Math.min(v.cliffMonths - 1, months.length); i++) {
      deferred += months[i]!;
      months[i] = 0;
    }
    if (deferred > 0) {
      const cliffIndex = Math.min(v.cliffMonths, v.totalMonths) - 1;
      months[cliffIndex] = months[cliffIndex]! + deferred;
      caveats.push(
        `${(deferred * 100).toFixed(1)}% of the grant is held behind the ${v.cliffMonths}-month cliff and ` +
          "is forfeited entirely by leaving before it.",
      );
    }
  }
  if (v.tranches.some((t) => t.cadence === "custom" && t.endMonth !== t.startMonth)) {
    caveats.push(
      "One or more tranches have a custom cadence that could not be expanded, so they are treated as vesting " +
        "in full at their end month. Confirm the real cadence against the grant agreement.",
    );
  }

  return valued(months, vestingAssumptions(v), caveats);
}

function vestingAssumptions(v: VestingSchedule): Assumption[] {
  return [
    { key: "total_months", value: String(v.totalMonths), why: "Length of the vesting schedule as written." },
    { key: "cliff_months", value: String(v.cliffMonths), why: "Nothing vests before the cliff; leaving earlier forfeits everything held behind it." },
    { key: "tranches", value: String(v.tranches.length), why: "Explicit tranches, each expanded by its own cadence." },
    ...v.tranches.map((t, i) => ({
      key: `tranche_${i + 1}`,
      value: `${(t.fractionOfGrant * 100).toFixed(1)}% across months ${t.startMonth}-${t.endMonth} (${t.cadence})`,
      why: "Stated so the curve can be checked against the grant agreement.",
    })),
  ];
}

/** Fraction of the grant vesting in each year 1..years. */
export function vestingByYear(vesting: VestingSchedule, years: number): Valued<readonly number[]> {
  if (years <= 0) throw new RangeError("vestingByYear(): years must be positive");
  const monthly = monthlyVesting(vesting);
  const out: number[] = [];
  for (let y = 1; y <= years; y++) {
    let acc = 0;
    for (let m = (y - 1) * 12 + 1; m <= y * 12 && m <= vesting.totalMonths; m++) {
      acc += monthly.value[m - 1]!;
    }
    out.push(acc);
  }

  const caveats = [...monthly.caveats];
  // A schedule is backloaded when the last year carries materially more than an
  // even share. That is a real economic term, not a formatting detail: it moves
  // value past the point at which most people leave.
  const evenShare = 1 / Math.max(1, Math.min(years, Math.ceil(vesting.totalMonths / 12)));
  const finalYear = out[out.length - 1] ?? 0;
  if (finalYear > evenShare * 1.5) {
    caveats.push(
      `Backloaded: ${(finalYear * 100).toFixed(0)}% of this grant vests in year ${out.length} alone, against ` +
        `${(evenShare * 100).toFixed(0)}% under an even schedule.`,
    );
  }

  return valued(out, monthly.assumptions, caveats);
}

export function vestedFractionAt(vesting: VestingSchedule, monthsElapsed: number): Valued<number> {
  const monthly = monthlyVesting(vesting);
  const assumptions = [
    ...monthly.assumptions,
    { key: "months_elapsed", value: String(monthsElapsed), why: "Tenure at the point being valued." },
  ];
  if (monthsElapsed < vesting.cliffMonths) {
    return valued(0, assumptions, [
      "Nothing has vested. Leaving now forfeits everything held behind the cliff.",
      ...monthly.caveats,
    ]);
  }
  const upTo = Math.min(Math.floor(monthsElapsed), vesting.totalMonths);
  let acc = 0;
  for (let i = 0; i < upTo; i++) acc += monthly.value[i]!;
  return valued(acc, assumptions, monthly.caveats);
}

export interface AccelerationRisk {
  readonly acceleration: VestingSchedule["acceleration"];
  readonly severity: "low" | "medium" | "high";
  readonly statement: string;
}

export function accelerationRisk(vesting: VestingSchedule): Valued<AccelerationRisk> {
  const map: Record<VestingSchedule["acceleration"], AccelerationRisk> = {
    single_trigger: {
      acceleration: "single_trigger",
      severity: "low",
      statement: "Single trigger: unvested units accelerate on a change of control alone.",
    },
    double_trigger: {
      acceleration: "double_trigger",
      severity: "medium",
      statement:
        "Double trigger: acceleration requires both a change of control AND a qualifying termination. " +
        "An acquirer who keeps you employed keeps your vesting schedule running.",
    },
    none: {
      acceleration: "none",
      severity: "high",
      statement:
        "No acceleration: an acquisition that ends the role can extinguish everything unvested on that date.",
    },
    unknown: {
      acceleration: "unknown",
      severity: "high",
      statement:
        "Acceleration terms were not stated. Treat as none until the plan document says otherwise.",
    },
  };
  return valued(map[vesting.acceleration], [
    { key: "acceleration", value: vesting.acceleration, why: "Read from the grant terms as written." },
  ]);
}

// ---------------------------------------------------------------------------
// AMT
// ---------------------------------------------------------------------------

/** 2026 AMT parameters. An ESTIMATE for planning; not tax advice. */
export type { FilingStatus };

export const AMT_2026 = {
  exemption: { single: 90_100, married_joint: 140_200, head_of_household: 90_100 },
  phaseoutThreshold: { single: 500_000, married_joint: 1_000_000, head_of_household: 500_000 },
  phaseoutRate: 0.5,
  rate26Ceiling: 244_500,
  lowerRate: 0.26,
  upperRate: 0.28,
} as const;

export interface AmtExposure {
  readonly applies: boolean;
  readonly bargainElement: Money;
  readonly amtIncome: Money;
  readonly exemptionAfterPhaseout: Money;
  readonly tentativeMinimumTax: Money;
  /** TMT less the regular tax already estimated — the incremental cost of exercising. */
  readonly incrementalAmt: Money;
}

/**
 * AMT exposure on an ISO exercise.
 *
 * The bargain element — (409A fair value minus strike) x shares exercised — is
 * not income for regular tax but IS an AMT preference item. People exercise ISOs
 * in a year when the paper is illiquid and then owe cash tax on a gain they
 * cannot sell. That is the failure mode this function exists to price.
 */
export function amtExposure(args: {
  instrument: EquityTerms["instrument"];
  unitsExercised: number;
  strikePerUnit: Money;
  fourOhNineAPerShare: Money;
  otherAmtIncome: Money;
  regularTaxEstimate: Money;
  filingStatus: FilingStatus;
}): Valued<AmtExposure> {
  const assumptions: Assumption[] = [
    { key: "instrument", value: args.instrument, why: "Only ISOs generate an AMT preference on exercise." },
    { key: "units_exercised", value: args.unitsExercised.toLocaleString("en-US"), why: "Shares actually exercised, not granted." },
    { key: "409a_per_share", value: formatUSD(args.fourOhNineAPerShare), why: "The fair value used for the bargain element." },
    { key: "strike_per_share", value: formatUSD(args.strikePerUnit), why: "What you pay to exercise." },
    { key: "filing_status", value: args.filingStatus, why: "Sets the exemption and the phaseout threshold." },
    { key: "tax_year", value: "2026", why: "Bracket and exemption figures are 2026 estimates." },
  ];
  const caveats = [
    "ESTIMATE ONLY, and not tax advice. State AMT, AMT credit carryforwards, other preference items and " +
      "prior-year positions are not modelled. Have a tax professional run your actual return.",
  ];

  const bargainElement = atLeastZero(
    timesCount(sub(args.fourOhNineAPerShare, args.strikePerUnit), args.unitsExercised),
  );

  if (args.instrument !== "ISO") {
    return valued(
      {
        applies: false,
        bargainElement,
        amtIncome: args.otherAmtIncome,
        exemptionAfterPhaseout: ZERO,
        tentativeMinimumTax: ZERO,
        incrementalAmt: ZERO,
      },
      assumptions,
      [
        ...caveats,
        args.instrument === "NSO" || args.instrument === "options_unspecified"
          ? "An NSO spread is ORDINARY INCOME at exercise and is withheld on the paycheck — a different problem " +
            "from AMT, and usually a larger one in the same year."
          : "RSUs are ordinary income as they vest; there is no AMT preference item here.",
      ],
    );
  }

  const amtIncome = add(args.otherAmtIncome, bargainElement);
  const threshold = money(AMT_2026.phaseoutThreshold[args.filingStatus]);
  const phaseout = scale(atLeastZero(sub(amtIncome, threshold)), AMT_2026.phaseoutRate);
  const exemptionAfterPhaseout = atLeastZero(sub(money(AMT_2026.exemption[args.filingStatus]), phaseout));

  const taxable = atLeastZero(sub(amtIncome, exemptionAfterPhaseout));
  const ceiling = money(AMT_2026.rate26Ceiling);
  const lowerPart = taxable.micros <= ceiling.micros ? taxable : ceiling;
  const upperPart = atLeastZero(sub(taxable, ceiling));
  const tentativeMinimumTax = add(
    scale(lowerPart, AMT_2026.lowerRate),
    scale(upperPart, AMT_2026.upperRate),
  );

  return valued(
    {
      applies: true,
      bargainElement,
      amtIncome,
      exemptionAfterPhaseout,
      tentativeMinimumTax,
      incrementalAmt: atLeastZero(sub(tentativeMinimumTax, args.regularTaxEstimate)),
    },
    assumptions,
    caveats,
  );
}

// ---------------------------------------------------------------------------
// NPV
// ---------------------------------------------------------------------------

export interface ScenarioNpv {
  readonly scenario: ScenarioName;
  readonly npv: Money;
  readonly annualGrowth: number;
  readonly survivalProbability: number;
  readonly perYear: readonly Money[];
}

export interface NpvResult {
  readonly bear: Money;
  readonly base: Money;
  readonly bull: Money;
  readonly detail: Readonly<Record<ScenarioName, ScenarioNpv>>;
  readonly totalVestedFraction: number;
}

/**
 * Risk-adjusted NPV of a grant over `years`, under bear/base/bull.
 *
 * Price path per year t: basis x (1 + growth)^t x (1 - dilution)^t, then
 * discounted at the personal discount rate and weighted by the scenario's
 * survival probability. Dilution and discount rate are INPUTS, never buried
 * constants, because they are exactly the levers a reader will want to argue with.
 */
export function equityNpv(inputs: NpvInputs): Valued<NpvResult> {
  const scenarios = inputs.scenarios ?? DEFAULT_SCENARIOS;
  if (inputs.units < 0) throw new RangeError("equityNpv(): units must be non-negative");
  if (inputs.discountRate <= -1) throw new RangeError("equityNpv(): discountRate must exceed -1");
  if (inputs.annualDilution < 0 || inputs.annualDilution >= 1) {
    throw new RangeError("equityNpv(): annualDilution must be in [0, 1)");
  }

  const schedule = vestingByYear(inputs.vesting, inputs.years);
  const isOption = inputs.instrument !== "RSU";
  const strike = inputs.strikePerUnit ?? ZERO;

  const detail = {} as Record<ScenarioName, ScenarioNpv>;
  for (const name of ["bear", "base", "bull"] as const) {
    const s = scenarios[name];
    const perYear: Money[] = [];
    let total = ZERO;
    for (let t = 1; t <= inputs.years; t++) {
      const fraction = schedule.value[t - 1] ?? 0;
      const growthFactor = Math.pow(1 + s.annualGrowth, t);
      const dilutionFactor = Math.pow(1 - inputs.annualDilution, t);
      const pricePerUnit = scale(inputs.basisPerUnit, growthFactor * dilutionFactor);
      // An option is worth the spread, and a spread cannot go below zero.
      const netPerUnit = isOption ? atLeastZero(sub(pricePerUnit, strike)) : pricePerUnit;
      const gross = timesCount(netPerUnit, inputs.units * fraction);
      const risked = scale(gross, s.survivalProbability);
      const discounted = dividedByRate(risked, Math.pow(1 + inputs.discountRate, t));
      perYear.push(discounted);
      total = add(total, discounted);
    }
    detail[name] = {
      scenario: name,
      npv: total,
      annualGrowth: s.annualGrowth,
      survivalProbability: s.survivalProbability,
      perYear,
    };
  }

  const totalVestedFraction = schedule.value.reduce((a, b) => a + b, 0);

  const assumptions: Assumption[] = [
    { key: "basis_per_unit", value: formatUSD(inputs.basisPerUnit), why: "A 409A or public price. A preferred price is never accepted here." },
    { key: "units", value: inputs.units.toLocaleString("en-US"), why: "Units in the grant." },
    { key: "instrument", value: inputs.instrument, why: "Options are valued on the spread; RSUs on the full price." },
    { key: "strike_per_unit", value: inputs.strikePerUnit ? formatUSD(inputs.strikePerUnit) : "n/a", why: "Subtracted from the price for options." },
    { key: "horizon_years", value: String(inputs.years), why: "Valuation horizon." },
    { key: "annual_dilution", value: `${(inputs.annualDilution * 100).toFixed(1)}%`, why: "Ownership lost to later rounds each year." },
    { key: "discount_rate", value: `${(inputs.discountRate * 100).toFixed(1)}%`, why: "Illiquid private paper is not a Treasury bill." },
    ...(["bear", "base", "bull"] as const).map((n) => ({
      key: `scenario_${n}`,
      value: `growth ${(scenarios[n].annualGrowth * 100).toFixed(0)}%, survival ${(scenarios[n].survivalProbability * 100).toFixed(0)}%`,
      why: "Stated so it can be argued with.",
    })),
    ...schedule.assumptions,
  ];

  const caveats = [
    "A scenario NPV is a planning figure, not a promise. Nothing here is a prediction of what the company is worth.",
    ...schedule.caveats,
  ];
  if (totalVestedFraction < 1) {
    caveats.push(
      `Only ${(totalVestedFraction * 100).toFixed(0)}% of the grant vests inside the ${inputs.years}-year horizon; ` +
        "the rest is outside this number entirely.",
    );
  }

  return valued(
    { bear: detail.bear.npv, base: detail.base.npv, bull: detail.bull.npv, detail, totalVestedFraction },
    assumptions,
    caveats,
  );
}

/**
 * NPV straight from parsed terms, refusing to value what cannot be valued.
 * The preferred-price rule is enforced here as well as in the normalizer, because
 * a caller reaching this function directly must hit the same wall.
 */
export function equityNpvFromTerms(
  terms: EquityTerms,
  opts: {
    fourOhNineAPerShare?: Money | null;
    years?: number;
    annualDilution?: number;
    discountRate?: number;
    scenarios?: NpvInputs["scenarios"];
  } = {},
): { state: "computed"; result: Valued<NpvResult> } | { state: "equity_value_unknown"; reason: string } {
  if (terms.instrument === "none") {
    return { state: "equity_value_unknown", reason: "There is no equity in this offer." };
  }
  if (terms.units === null) {
    return { state: "equity_value_unknown", reason: "The grant has no stated unit count." };
  }
  if (!terms.vesting) {
    return { state: "equity_value_unknown", reason: "The grant has no stated vesting schedule." };
  }
  try {
    validateVestingSchedule(terms.vesting);
  } catch (e) {
    return {
      state: "equity_value_unknown",
      reason: `The vesting schedule does not describe the whole grant: ${(e as Error).message}`,
    };
  }

  let basis: Money | null = opts.fourOhNineAPerShare ?? null;
  if (!basis && terms.quotedValue && terms.units > 0) {
    if (terms.quotedBasis === "409a" || terms.quotedBasis === "public_market") {
      basis = perCount(terms.quotedValue, terms.units);
    }
  }
  if (!basis) {
    return {
      state: "equity_value_unknown",
      reason:
        terms.quotedBasis === "preferred_price"
          ? "The grant was quoted at the last preferred price. Preferred is not common, so that figure is not a " +
            "basis for value. Obtain the 409A."
          : "No 409A, public market price, or other defensible per-unit basis is available.",
    };
  }

  return {
    state: "computed",
    result: equityNpv({
      units: terms.units,
      basisPerUnit: basis,
      strikePerUnit: terms.strike,
      instrument: terms.instrument,
      vesting: terms.vesting,
      years: opts.years ?? 4,
      annualDilution: opts.annualDilution ?? 0.15,
      discountRate: opts.discountRate ?? 0.25,
      scenarios: opts.scenarios,
    }),
  };
}
