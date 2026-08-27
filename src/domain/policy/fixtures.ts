import type { EvidenceInterval, NormalizedOffer, UserPreferences } from "@/contracts/policy";
import { ZERO, money } from "@/domain/money/money";
import type { EvidenceCeilings, PolicyInputs } from "./inputs";

export function prefs(overrides: Partial<UserPreferences> = {}): UserPreferences {
  return {
    targetRecurring: money(280_000),
    minimumRecurring: null,
    targetOneTime: null,
    minimumOneTime: null,
    // Equity rarely has a user-anchored target, so the C-axis ask derives from a
    // published per-policy uplift. Null here means "use the documented default",
    // which the strategy records in constraintsApplied so the page can name it.
    equityUpliftByPolicy: null,
    allowSubstitution: false,
    authorizeStretch: false,
    bridgeYears: 2,
    riskPosture: "balanced",
    componentPriority: ["A_recurring_cash", "B_one_time_cash", "C_equity"],
    ...overrides,
  };
}

export function interval(
  p25: number,
  p50: number,
  p75: number,
  overrides: Partial<EvidenceInterval> = {},
): EvidenceInterval {
  return {
    p25: money(p25),
    p50: money(p50),
    p75: money(p75),
    n: 40,
    mappingConfidence: 0.8,
    sourceKeys: ["bls_oews:15-1252", "dol:h1b-2026"],
    ...overrides,
  };
}

export function normalized(overrides: Partial<NormalizedOffer> = {}): NormalizedOffer {
  const base = overrides.baseSalary ?? money(200_000);
  const bonusPct = overrides.bonusPct ?? 0.2;
  const attainmentPrior = overrides.attainmentPrior ?? 0.9;
  return {
    baseSalary: base,
    fixedRecurring: ZERO,
    bonusPct,
    attainmentPrior,
    // 200,000 + 200,000 x 0.2 x 0.9 = 236,000
    recurringCash: money(236_000),
    oneTimeCash: ZERO,
    equityUnits: null,
    equityValue: null,
    equityValueState: "none",
    ...overrides,
  };
}

export function evidence(overrides: Partial<EvidenceCeilings> = {}): EvidenceCeilings {
  return {
    baseSalary: interval(210_000, 232_000, 250_000),
    oneTimeCash: null,
    equityNpvPerUnit: null,
    equityUnitsCeiling: null,
    ...overrides,
  };
}

export function inputs(overrides: Partial<PolicyInputs> = {}): PolicyInputs {
  return {
    offer: normalized(),
    prefs: prefs(),
    evidence: evidence(),
    ...overrides,
  };
}
