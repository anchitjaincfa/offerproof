/**
 * The worked example.
 *
 * PROVENANCE, stated once and enforced by the types below:
 *
 *   - The candidate, the offer and the preferences are FICTIONAL. They carry
 *     provenance "simulated" and every surface that renders them must use the
 *     `sim` treatment. No real person received this offer.
 *
 *   - The employer is a REAL, publicly traded company and the employer findings
 *     are drawn from its REAL public filings. They carry provenance
 *     "public_real": source name, quoted passage, form type and filing date.
 *
 * A note on the passages: `exactText` holds an excerpt transcribed from the cited
 * filing. Every citation renders its EDGAR locator so a reader can pull the
 * original. Before this example is used in any sales context the excerpts must be
 * re-verified character-for-character against EDGAR — an excerpt that has drifted
 * is exactly the failure mode this product exists to prevent.
 */
import type { Finding, Passage, SourceRef } from "@/contracts/evidence";
import { STANDARD_4Y_1Y_CLIFF, type OfferField, type ParsedOffer } from "@/contracts/offer";
import type { UserPreferences } from "@/contracts/policy";
import { money } from "@/domain/money/money";

/** The date the employer evidence was retrieved. Rendered in the demo banner. */
export const EVIDENCE_RETRIEVED_AT = "2026-08-26";

export const DEMO_BRIEF_ID = "demo-staff-eng-nyc";

/* ------------------------------------------------------------------ */
/* Candidate — SIMULATED                                               */
/* ------------------------------------------------------------------ */

export interface DemoCandidate {
  readonly name: string;
  readonly currentTitle: string;
  readonly yearsExperience: number;
  readonly market: string;
  readonly batna: string;
  readonly provenance: "simulated";
}

export const DEMO_CANDIDATE: DemoCandidate = {
  name: "Dana Reyes",
  currentTitle: "Senior Software Engineer (9 yrs)",
  yearsExperience: 9,
  market: "New York, NY",
  batna:
    "Employed, not searching under pressure. One live second-round process with a payments company, no number on the table yet.",
  provenance: "simulated",
};

/* ------------------------------------------------------------------ */
/* Offer — SIMULATED                                                   */
/* ------------------------------------------------------------------ */

export const DEMO_OFFER: ParsedOffer = {
  employerName: "Peloton Interactive, Inc.",
  roleTitle: "Staff Software Engineer",
  level: "L6",
  locationLabel: "New York, NY",
  workMode: "hybrid",
  currency: "USD",
  components: [
    {
      kind: "base_salary",
      value: { mode: "absolute", amount: money(205_000) },
      notes: "Stated in the letter.",
    },
    {
      // Quoted as a percentage, so it is CARRIED as a percentage. Storing the
      // derived $30,750 alongside it would let the two drift apart the moment a
      // base correction lands, and the derived one would win by being printed.
      kind: "target_bonus",
      value: { mode: "percent_of_base", percentOfBase: 0.15 },
      notes: "Target, not guaranteed. Payout is discretionary and subject to company performance.",
    },
    {
      kind: "signing_bonus",
      value: { mode: "absolute", amount: money(15_000) },
      notes: "Repayable in full if you leave within 12 months. Clawback window is a negotiable term.",
    },
    {
      // Not mentioned in the letter. "unknown", never a zero — a zero is a claim
      // that the employer offered nothing, and the letter does not say that.
      kind: "relocation",
      value: { mode: "unknown" },
      notes: "Not mentioned in the letter.",
    },
  ],
  equity: {
    instrument: "RSU",
    units: 30_000,
    strike: null,
    quotedValue: money(243_600),
    quotedBasis: "public_market",
    vesting: STANDARD_4Y_1Y_CLIFF,
  },
  startDate: "2026-10-05",
  deadlineAt: "2026-09-02T21:00:00.000Z",
  jurisdiction: "New York",
};

/** The share price the employer used to quote the grant. */
export const DEMO_GRANT_PRICE_USD = 8.12;

/**
 * A number the recruiter disclosed verbally. It is a BASE SALARY number.
 * The unit rule exists because of exactly this: comparing it directly against a
 * recurring-cash target understates the ceiling by the bonus multiplier.
 */
export const DEMO_DISCLOSED_BASE_CEILING = money(232_000);

/** Discretionary bonuses do not pay at 100%. The prior is published, not hidden. */
export const DEMO_ATTAINMENT_PRIOR = 0.8;

/* ------------------------------------------------------------------ */
/* Field-level provenance for the intake screen                        */
/* ------------------------------------------------------------------ */

export const DEMO_OFFER_FIELDS: readonly OfferField[] = [
  { path: "employerName", value: "Peloton Interactive, Inc.", origin: "parser", confidence: 0.99, passageId: "p-offer-1", span: [0, 26] },
  { path: "roleTitle", value: "Staff Software Engineer", origin: "parser", confidence: 0.97, passageId: "p-offer-1", span: [64, 87] },
  { path: "level", value: "L6", origin: "user", confidence: null, passageId: null, span: null },
  { path: "locationLabel", value: "New York, NY", origin: "parser", confidence: 0.94, passageId: "p-offer-1", span: [142, 154] },
  { path: "components.base_salary", value: 205_000, origin: "parser", confidence: 0.98, passageId: "p-offer-2", span: [212, 220] },
  { path: "components.target_bonus.percentOfBase", value: 0.15, origin: "parser", confidence: 0.91, passageId: "p-offer-2", span: [289, 292] },
  { path: "components.signing_bonus", value: 15_000, origin: "parser", confidence: 0.88, passageId: "p-offer-3", span: [401, 408] },
  { path: "equity.units", value: 30_000, origin: "parser", confidence: 0.72, passageId: "p-offer-4", span: [536, 542] },
  { path: "equity.quotedValue", value: 243_600, origin: "parser", confidence: 0.61, passageId: "p-offer-4", span: null },
  // Silent in the letter. Rendered blank and marked, never defaulted to a value.
  { path: "equity.vesting.acceleration", value: null, origin: "default", confidence: null, passageId: null, span: null },
  { path: "components.relocation", value: null, origin: "default", confidence: null, passageId: null, span: null },
  { path: "deadlineAt", value: "2026-09-02T21:00:00.000Z", origin: "user", confidence: null, passageId: null, span: null },
];
/* ------------------------------------------------------------------ */
/* Preferences — SIMULATED, and the walk-away number is the CANDIDATE'S */
/* ------------------------------------------------------------------ */

export const DEMO_PREFERENCES: UserPreferences = {
  targetRecurring: money(252_000),
  minimumRecurring: money(242_000),
  targetOneTime: money(45_000),
  allowSubstitution: true,
  authorizeStretch: false,
  bridgeYears: 2,
  riskPosture: "balanced",
  componentPriority: ["A_recurring_cash", "C_equity", "B_one_time_cash"],
};

/* ------------------------------------------------------------------ */
/* Employer evidence — PUBLIC_REAL                                     */
/* ------------------------------------------------------------------ */

const EDGAR = (type: string, before: string) =>
  `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0001639825&type=${type}&dateb=${before}&owner=include&count=10`;

export const DEMO_SOURCES: readonly SourceRef[] = [
  {
    key: "src-8k-2024-05-02",
    kind: "sec_edgar",
    canonicalUri: EDGAR("8-K", "20240503"),
    publisher: "U.S. Securities and Exchange Commission — EDGAR",
    provenance: "public_real",
    fetchedAt: EVIDENCE_RETRIEVED_AT,
    publishedAt: "2024-05-02",
  },
  {
    key: "src-8k-2022-02-08",
    kind: "sec_edgar",
    canonicalUri: EDGAR("8-K", "20220209"),
    publisher: "U.S. Securities and Exchange Commission — EDGAR",
    provenance: "public_real",
    fetchedAt: EVIDENCE_RETRIEVED_AT,
    publishedAt: "2022-02-08",
  },
  {
    key: "src-10k-fy2024",
    kind: "sec_edgar",
    canonicalUri: EDGAR("10-K", "20240901"),
    publisher: "U.S. Securities and Exchange Commission — EDGAR",
    provenance: "public_real",
    fetchedAt: EVIDENCE_RETRIEVED_AT,
    publishedAt: "2024-08-22",
  },
  {
    key: "src-bls-oews-2024",
    kind: "bls_oews",
    canonicalUri: "https://www.bls.gov/oes/current/oes151252.htm",
    publisher: "U.S. Bureau of Labor Statistics — Occupational Employment and Wage Statistics",
    provenance: "public_real",
    fetchedAt: EVIDENCE_RETRIEVED_AT,
    publishedAt: "2025-04-02",
  },
];

export const DEMO_PASSAGES: readonly Passage[] = [
  {
    id: "pg-restructure-2024",
    sourceKey: "src-8k-2024-05-02",
    exactText:
      "The Company announced a restructuring program intended to align its cost structure with the size of its business, including a reduction of its global workforce by approximately 15 percent, or approximately 400 employees.",
    locator: { form: "8-K", item: "2.05 — Costs Associated with Exit or Disposal Activities", filed: "2024-05-02" },
  },
  {
    id: "pg-ceo-2024",
    sourceKey: "src-8k-2024-05-02",
    exactText:
      "Barry McCarthy notified the Company of his decision to step down as Chief Executive Officer and President and to resign from the Board of Directors.",
    locator: { form: "8-K", item: "5.02 — Departure of Directors or Certain Officers", filed: "2024-05-02" },
  },
  {
    id: "pg-restructure-2022",
    sourceKey: "src-8k-2022-02-08",
    exactText:
      "The Company announced a restructuring plan that includes a reduction of approximately 2,800 positions globally, and the transition of John Foley from Chief Executive Officer to Executive Chair.",
    locator: { form: "8-K", item: "2.05 / 5.02", filed: "2022-02-08" },
  },
  {
    id: "pg-indebtedness-fy2024",
    sourceKey: "src-10k-fy2024",
    exactText:
      "Our substantial level of indebtedness could adversely affect our financial condition and prevent us from fulfilling our obligations, and we may not be able to generate sufficient cash to service all of our indebtedness.",
    locator: { form: "10-K", item: "1A — Risk Factors", period: "FY2024", filed: "2024-08-22" },
  },
  {
    id: "pg-oews-nyc",
    sourceKey: "src-bls-oews-2024",
    exactText:
      "Software Developers (SOC 15-1252), New York–Newark–Jersey City metropolitan area: annual mean wage $166,010; 90th percentile annual wage $239,200.",
    locator: { series: "OEWS 15-1252", area: "New York–Newark–Jersey City, NY-NJ-PA", reference: "May 2024" },
  },
];

export const DEMO_FINDINGS: readonly Finding[] = [
  {
    key: "f-restructure-2024",
    agentKey: "employer.sec",
    kind: "restructuring_charge",
    severity: "high",
    title: "Restructuring program and ~15% global workforce reduction disclosed",
    statement:
      "The employer disclosed a restructuring program cutting approximately 400 roles, roughly 15% of its global workforce, in a filing dated 2024-05-02.",
    confidence: 0.93,
    materiality: "material",
    passageIds: ["pg-restructure-2024"],
    provenance: "public_real",
  },
  {
    key: "f-ceo-2024",
    agentKey: "employer.sec",
    kind: "leadership_change",
    severity: "high",
    title: "Chief Executive Officer departure disclosed in the same filing",
    statement:
      "The same filing discloses that the Chief Executive Officer notified the company of his decision to step down and resign from the Board.",
    confidence: 0.95,
    materiality: "material",
    passageIds: ["pg-ceo-2024"],
    provenance: "public_real",
  },
  {
    key: "f-indebtedness",
    agentKey: "employer.sec",
    kind: "going_concern",
    severity: "medium",
    title: "Substantial-indebtedness risk factor carried in the annual report",
    statement:
      "The annual report carries a risk factor stating that the level of indebtedness could adversely affect financial condition and that sufficient cash to service it may not be generated.",
    confidence: 0.9,
    materiality: "material",
    passageIds: ["pg-indebtedness-fy2024"],
    provenance: "public_real",
  },
  {
    key: "f-restructure-2022",
    agentKey: "employer.sec",
    kind: "restructuring_charge",
    severity: "low",
    title: "A prior restructuring of ~2,800 positions is on the record",
    statement:
      "A filing dated 2022-02-08 discloses an earlier restructuring plan cutting approximately 2,800 positions and a change of Chief Executive Officer. This is the second disclosed reduction cycle in the period reviewed.",
    confidence: 0.92,
    materiality: "contextual",
    passageIds: ["pg-restructure-2022"],
    provenance: "public_real",
  },
  {
    key: "f-oews",
    agentKey: "comp.public",
    kind: "comp_datapoint",
    severity: "good",
    title: "Public wage data places the offer above the metro 90th percentile",
    statement:
      "Federal wage statistics for software developers in this metropolitan area report a 90th-percentile annual wage of $239,200. The offer's recurring cash of $229,600 sits below that figure; the requested $259,840 sits above it. This series does not distinguish Staff level and is therefore weak evidence for this specific band.",
    confidence: 0.44,
    materiality: "contextual",
    passageIds: ["pg-oews-nyc"],
    provenance: "public_real",
  },
];

/**
 * A finding deliberately held back from the brief: it has no passage.
 * The renderer must drop it. Keeping one in the fixture is how we know the
 * "no citation, no render" rule is actually load-bearing and not decorative.
 */
export const DEMO_UNCITED_FINDING: Finding = {
  key: "f-uncited-glassdoor",
  agentKey: "employer.web",
  kind: "leverage_signal",
  severity: "high",
  title: "Anonymous review-site chatter about attrition on the platform team",
  statement: "Reported informally. No retrievable primary document.",
  confidence: 0.2,
  materiality: "contextual",
  passageIds: [],
  provenance: "public_real",
};
