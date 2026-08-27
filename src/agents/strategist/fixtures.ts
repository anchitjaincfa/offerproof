import type { ParsedOffer } from "@/contracts/offer";
import type {
  EvidenceInterval,
  NormalizedOffer,
  StrategyDecision,
  UserPreferences,
} from "@/contracts/policy";
import { money } from "@/domain/money/money";
import type { PolicyEngine } from "./policyPort";

/**
 * A stand-in policy engine for tests and the offline demo.
 *
 * It is NOT the policy engine: it returns a fixed, contract-shaped decision so
 * the orchestration seam can be exercised before `@/domain/policy` is merged.
 * Swapping in the real engine changes nothing on this side of the seam.
 */
export const SAMPLE_OFFER: NormalizedOffer = {
  recurringCash: money(178_000),
  oneTimeCash: money(20_000),
  baseSalary: money(165_000),
  fixedRecurring: money(0),
  bonusPct: 0.15,
  attainmentPrior: 0.52,
  equityUnits: 4_000,
  equityValue: money(96_000),
  equityValueState: "computed",
};

export const SAMPLE_PREFERENCES: UserPreferences = {
  targetRecurring: money(205_000),
  minimumRecurring: money(190_000),
  targetOneTime: money(35_000),
  allowSubstitution: false,
  authorizeStretch: true,
  bridgeYears: 4,
  riskPosture: "balanced",
  componentPriority: ["A_recurring_cash", "B_one_time_cash", "C_equity"],
};

export const SAMPLE_EVIDENCE: EvidenceInterval = {
  p25: money(182_000),
  p50: money(201_000),
  p75: money(224_000),
  n: 46,
  mappingConfidence: 0.71,
  sourceKeys: ["bls-oews:15-1252:41860"],
};

export const SAMPLE_PARSED_OFFER: ParsedOffer = {
  employerName: "Intel Corporation",
  roleTitle: "Staff Software Engineer",
  level: "L6",
  locationLabel: "Santa Clara, CA",
  workMode: "hybrid",
  currency: "USD",
  components: [],
  equity: {
    instrument: "RSU",
    units: 4_000,
    strike: null,
    quotedValue: money(96_000),
    quotedBasis: "public_market",
    vesting: { totalMonths: 48, cliffMonths: 12, backloaded: false, acceleration: "double_trigger" },
  },
  startDate: "2026-10-05",
  deadlineAt: "2026-09-04",
  jurisdiction: "CA",
};

export const SAMPLE_DECISION: StrategyDecision = {
  policyVersion: "policy-2026.08.1",
  verdict: "counter",
  selectedPolicy: "balanced",
  lambda: 0.5,
  openingAnchorRecurring: money(216_000),
  requestedBaseSalary: money(196_000),
  componentRequests: [
    {
      axis: "A_recurring_cash",
      label: "Base salary",
      delta: money(31_000),
      absoluteAsk: money(196_000),
      rationale: "The benchmark midpoint for this level and metro sits above the current base.",
      calculationId: "calc:base",
    },
    {
      axis: "B_one_time_cash",
      label: "Signing bonus",
      delta: money(15_000),
      absoluteAsk: money(35_000),
      rationale: "One-time cash bridges the first-year gap without moving the recurring band.",
      calculationId: "calc:signing",
    },
  ],
  askLadder: [
    { tier: "must_have", axis: "A_recurring_cash", label: "Base salary", detail: "Reach the recurring minimum." },
    { tier: "should_have", axis: "B_one_time_cash", label: "Signing bonus", detail: "Cover the first-year shortfall." },
    { tier: "nice_to_have", axis: "C_equity", label: "Equity refresh timing", detail: "Confirm the first refresh cycle." },
  ],
  constraintsApplied: ["recurring minimum enforced without substitution"],
  stretchAnchor: true,
  failures: [],
  evidenceConfidence: 0.71,
  policyAggressiveness: 0.5,
  uncertainties: ["Bonus attainment prior is an estimate, not a disclosed figure."],
  calculationIds: ["calc:base", "calc:signing"],
  evidenceIds: ["bls-oews:15-1252:41860"],
};

export const samplePolicyEngine: PolicyEngine = () => SAMPLE_DECISION;
