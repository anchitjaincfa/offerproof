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
 * A note on the passages: every `exactText` below was matched character-for-
 * character against the document at its `canonicalUri` on the date recorded in
 * `VERIFICATION_LOG`. Comparison was made after HTML tag stripping, entity
 * unescaping and whitespace collapsing — the quoted characters themselves are
 * unaltered, curly quotation marks and all. The single non-prose passage is the
 * BLS row, whose `exactText` transcribes the cell values of a named spreadsheet
 * row rather than a sentence; its locator says so.
 *
 * VERIFICATION_LOG is the audit trail. If a passage is edited, the log entry
 * must be re-earned by re-checking the filing — an excerpt that has drifted is
 * exactly the failure mode this product exists to prevent.
 */
import type { Finding, Passage, SourceRef } from "@/contracts/evidence";
import { STANDARD_4Y_1Y_CLIFF, type OfferField, type ParsedOffer } from "@/contracts/offer";
import type { UserPreferences } from "@/contracts/policy";
import { money } from "@/domain/money/money";

/** The date the employer evidence was retrieved and re-verified. Rendered in the demo banner. */
export const EVIDENCE_RETRIEVED_AT = "2026-08-27";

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

/**
 * The share price the SIMULATED letter used to quote the grant. It is part of
 * the fictional offer, not a quoted market price for PTON on any date, and it
 * is not covered by the "employer evidence is real" claim in the banner.
 */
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
  minimumOneTime: null,
  // Equity has no user-anchored target here, so the C-axis ask uses the
  // published per-policy uplift and the page names that assumption.
  equityUpliftByPolicy: null,
  allowSubstitution: true,
  authorizeStretch: false,
  bridgeYears: 2,
  riskPosture: "balanced",
  componentPriority: ["A_recurring_cash", "C_equity", "B_one_time_cash"],
};

/* ------------------------------------------------------------------ */
/* Employer evidence — PUBLIC_REAL                                     */
/*                                                                     */
/* canonicalUri points at the exact primary document on EDGAR, not at  */
/* a search form. Every URI below returned HTTP 200 on the date in     */
/* VERIFICATION_LOG.                                                   */
/* ------------------------------------------------------------------ */

const CIK = "1639825";
const ARCHIVE = (accessionNoDashes: string, file: string) =>
  `https://www.sec.gov/Archives/edgar/data/${CIK}/${accessionNoDashes}/${file}`;

export const DEMO_SOURCES: readonly SourceRef[] = [
  {
    // Accession 0001639825-24-000049 — Form 8-K, Item 7.01, Exhibit 99.2.
    key: "src-8k-2024-restructuring",
    kind: "sec_edgar",
    canonicalUri: ARCHIVE("000163982524000049", "ptonpressreleaserestructur.htm"),
    publisher: "U.S. Securities and Exchange Commission — EDGAR",
    provenance: "public_real",
    fetchedAt: EVIDENCE_RETRIEVED_AT,
    publishedAt: "2024-05-02",
  },
  {
    // Accession 0001639825-24-000056 — a SEPARATE Form 8-K filed the same day,
    // Item 5.02. Earliest event reported 2024-04-27.
    key: "src-8k-2024-ceo",
    kind: "sec_edgar",
    canonicalUri: ARCHIVE("000163982524000056", "pton-20240427.htm"),
    publisher: "U.S. Securities and Exchange Commission — EDGAR",
    provenance: "public_real",
    fetchedAt: EVIDENCE_RETRIEVED_AT,
    publishedAt: "2024-05-02",
  },
  {
    // Accession 0001639825-22-000007 — Form 8-K, Item 7.01, Exhibit 99.2.
    key: "src-8k-2022-restructuring",
    kind: "sec_edgar",
    canonicalUri: ARCHIVE("000163982522000007", "pressreleaseannouncingrest.htm"),
    publisher: "U.S. Securities and Exchange Commission — EDGAR",
    provenance: "public_real",
    fetchedAt: EVIDENCE_RETRIEVED_AT,
    publishedAt: "2022-02-08",
  },
  {
    // Accession 0001639825-22-000014 — a SEPARATE Form 8-K filed the same day,
    // Item 5.02. Earliest event reported 2022-02-05.
    key: "src-8k-2022-ceo",
    kind: "sec_edgar",
    canonicalUri: ARCHIVE("000163982522000014", "pton-20220205.htm"),
    publisher: "U.S. Securities and Exchange Commission — EDGAR",
    provenance: "public_real",
    fetchedAt: EVIDENCE_RETRIEVED_AT,
    publishedAt: "2022-02-08",
  },
  {
    // Accession 0001639825-26-000038 — Form 10-K for the fiscal year ended
    // 2026-06-30. The most recent annual report as at the retrieval date.
    key: "src-10k-fy2026",
    kind: "sec_edgar",
    canonicalUri: ARCHIVE("000163982526000038", "pton-20260630.htm"),
    publisher: "U.S. Securities and Exchange Commission — EDGAR",
    provenance: "public_real",
    fetchedAt: EVIDENCE_RETRIEVED_AT,
    publishedAt: "2026-08-06",
  },
  {
    // The May 2025 OEWS metropolitan-area data file. The per-area HTML profile
    // pages (oes_35620.htm) now redirect to the tables index, so the data file
    // itself is the retrievable primary source. Released 2026-05-15, USDL-26-0725.
    key: "src-bls-oews-may2025",
    kind: "bls_oews",
    canonicalUri: "https://www.bls.gov/oes/special-requests/oesm25ma.zip",
    publisher: "U.S. Bureau of Labor Statistics — Occupational Employment and Wage Statistics",
    provenance: "public_real",
    fetchedAt: EVIDENCE_RETRIEVED_AT,
    publishedAt: "2026-05-15",
  },
];

export const DEMO_PASSAGES: readonly Passage[] = [
  {
    id: "pg-restructure-2024",
    sourceKey: "src-8k-2024-restructuring",
    exactText:
      "Reduce global headcount by approximately 15%, which impacts roughly 400 Peloton team members.",
    locator: {
      form: "8-K",
      item: "7.01 — Regulation FD Disclosure",
      exhibit: "99.2 — Press Release Announcing Restructuring Plan",
      accession: "0001639825-24-000049",
      filed: "2024-05-02",
    },
  },
  {
    id: "pg-ceo-resign-2024",
    sourceKey: "src-8k-2024-ceo",
    exactText:
      "On April 27, 2024, Barry McCarthy notified Peloton Interactive, Inc. (the “Company”) of his resignation from the Company’s Board of Directors (the “Board”) as a Class I director, effective April 28, 2024.",
    locator: {
      form: "8-K",
      item: "5.02 — Departure of Directors or Certain Officers",
      accession: "0001639825-24-000056",
      filed: "2024-05-02",
    },
  },
  {
    id: "pg-ceo-transition-2024",
    sourceKey: "src-8k-2024-ceo",
    exactText:
      "Effective as of the close of business on May 2, 2024, Mr. McCarthy will transition from President and Chief Executive Officer (“CEO”) of the Company to a non-executive, strategic advisory role.",
    locator: {
      form: "8-K",
      item: "5.02 — Departure of Directors or Certain Officers",
      accession: "0001639825-24-000056",
      filed: "2024-05-02",
    },
  },
  {
    id: "pg-restructure-2022",
    sourceKey: "src-8k-2022-restructuring",
    exactText: "This will result in the reduction of approximately 2,800 global positions.",
    locator: {
      form: "8-K",
      item: "7.01 — Regulation FD Disclosure",
      exhibit: "99.2 — Press Release Announcing Restructuring Plan",
      accession: "0001639825-22-000007",
      filed: "2022-02-08",
    },
  },
  {
    id: "pg-ceo-2022",
    sourceKey: "src-8k-2022-ceo",
    exactText:
      "On February 7, 2022, the Board appointed Barry McCarthy as the Chief Executive Officer and President of the Company to succeed John Foley, the Company’s Co-Founder and former Chief Executive Officer, in this role, and appointed Mr. Foley as Executive Chair of the Board, in each case, as of February 9, 2022 (the “CEO Commencement Date”).",
    locator: {
      form: "8-K",
      item: "5.02 — Departure of Directors or Certain Officers",
      accession: "0001639825-22-000014",
      filed: "2022-02-08",
    },
  },
  {
    id: "pg-indebtedness-fy2026",
    sourceKey: "src-10k-fy2026",
    exactText:
      "As of June 30, 2026, we had approximately $1.3 billion aggregate principal amount in total indebtedness ($980.0 million of which was secured indebtedness) and approximately $100.0 million of available borrowing capacity under our revolving credit facility.",
    locator: {
      form: "10-K",
      item: "1A — Risk Factors, under “Risks Related to Our Indebtedness”",
      period: "FY2026 (fiscal year ended 2026-06-30)",
      accession: "0001639825-26-000038",
      filed: "2026-08-06",
    },
  },
  {
    // Not prose: the cell values of one row of a published spreadsheet,
    // transcribed exactly as the file stores them (unformatted integers).
    id: "pg-oews-nyc-2025",
    sourceKey: "src-bls-oews-may2025",
    exactText:
      "AREA 35620 · AREA_TITLE New York-Newark-Jersey City, NY-NJ · OCC_CODE 15-1252 · OCC_TITLE Software Developers · TOT_EMP 121000 · A_MEAN 165870 · A_MEDIAN 166830 · A_PCT90 224590",
    locator: {
      series: "OEWS 15-1252 Software Developers",
      area: "New York-Newark-Jersey City, NY-NJ (MSA 35620)",
      reference: "May 2025",
      file: "oesm25ma/MSA_M2025_dl.xlsx (row transcription, not a quoted sentence)",
      released: "2026-05-15",
    },
  },
];

export const DEMO_FINDINGS: readonly Finding[] = [
  {
    key: "f-restructure-2024",
    agentKey: "employer.sec",
    kind: "restructuring_charge",
    severity: "high",
    title: "Restructuring plan and ~15% global headcount reduction disclosed",
    statement:
      "A Form 8-K filed 2024-05-02 (accession 0001639825-24-000049) furnishes a press release announcing a restructuring plan under which the company expects to reduce global headcount by approximately 15%, impacting roughly 400 team members.",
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
    title: "Chief Executive Officer departure disclosed in a separate 8-K filed the same day",
    statement:
      "A separate Form 8-K filed the same day (accession 0001639825-24-000056) discloses that on 2024-04-27 the Chief Executive Officer notified the company of his resignation from the Board, and that effective 2024-05-02 he moved from President and Chief Executive Officer to a non-executive advisory role.",
    confidence: 0.95,
    materiality: "material",
    passageIds: ["pg-ceo-resign-2024", "pg-ceo-transition-2024"],
    provenance: "public_real",
  },
  {
    key: "f-indebtedness",
    agentKey: "employer.sec",
    kind: "going_concern",
    severity: "medium",
    title: "Indebtedness risk factor and a $1.3 billion debt balance in the latest annual report",
    statement:
      "The Form 10-K for the fiscal year ended 2026-06-30, filed 2026-08-06 (accession 0001639825-26-000038), carries a risk factor under “Risks Related to Our Indebtedness” disclosing approximately $1.3 billion of total indebtedness, of which approximately $980.0 million was secured, and approximately $100.0 million of available revolving borrowing capacity. The filing states no going-concern qualification.",
    confidence: 0.9,
    materiality: "material",
    passageIds: ["pg-indebtedness-fy2026"],
    provenance: "public_real",
  },
  {
    key: "f-restructure-2022",
    agentKey: "employer.sec",
    kind: "restructuring_charge",
    severity: "low",
    title: "A prior restructuring of ~2,800 positions is on the record",
    statement:
      "A Form 8-K filed 2022-02-08 (accession 0001639825-22-000007) discloses an earlier restructuring plan resulting in the reduction of approximately 2,800 global positions. A separate Form 8-K filed the same day (accession 0001639825-22-000014) discloses that the Board appointed a new Chief Executive Officer and President and moved the outgoing Chief Executive Officer to Executive Chair. This is the second disclosed reduction cycle in the period reviewed.",
    confidence: 0.92,
    materiality: "contextual",
    passageIds: ["pg-restructure-2022", "pg-ceo-2022"],
    provenance: "public_real",
  },
  {
    key: "f-oews",
    agentKey: "comp.public",
    kind: "comp_datapoint",
    severity: "good",
    title: "Public wage data places the offer above the metro 90th percentile",
    statement:
      "May 2025 federal wage statistics for Software Developers (SOC 15-1252) in the New York-Newark-Jersey City, NY-NJ metropolitan area report an annual mean wage of $165,870 and a 90th-percentile annual wage of $224,590 across 121,000 jobs. The offer's recurring cash of $229,600 sits above that 90th-percentile figure, and the requested $259,840 sits further above it. This series does not distinguish Staff level and is therefore weak evidence for this specific band.",
    confidence: 0.44,
    materiality: "contextual",
    passageIds: ["pg-oews-nyc-2025"],
    provenance: "public_real",
  },
];

/**
 * A finding deliberately held back from the brief: it has no passage.
 * The renderer must drop it. Keeping one in the fixture is how we know the
 * "no citation, no render" rule is actually load-bearing and not decorative.
 *
 * It is marked "simulated", not "public_real": it is a control invented for
 * this fixture and there is no document behind it. An unverifiable claim never
 * carries a public_real label here, not even one the renderer will discard.
 */
export const DEMO_UNCITED_FINDING: Finding = {
  key: "f-uncited-control",
  agentKey: "employer.web",
  kind: "leverage_signal",
  severity: "high",
  title: "Fixture control — a finding with no retrievable passage",
  statement:
    "Invented for this fixture to exercise the drop rule. No source, no passage, and it must never render.",
  confidence: 0.2,
  materiality: "contextual",
  passageIds: [],
  provenance: "simulated",
};

/* ------------------------------------------------------------------ */
/* Verification log — the audit trail behind the demo banner           */
/* ------------------------------------------------------------------ */

export type VerificationStatus = "verified" | "corrected" | "removed" | "reclassified";

export interface VerificationRecord {
  /** The passage this record covers, or null where the subject is a finding. */
  readonly passageId: string | null;
  readonly findingKey: string;
  readonly status: VerificationStatus;
  /** The document actually opened and read. Returned HTTP 200 on `checkedAt`. */
  readonly sourceUrl: string;
  readonly accession: string | null;
  readonly filedAt: string | null;
  readonly checkedAt: string;
  /** What was wrong before, and what the check established. */
  readonly note: string;
}

/**
 * Every employer-evidence claim in this fixture, with what the 2026-08-27 check
 * against EDGAR and the BLS OEWS data files established. No claim is carried at
 * "public_real" without a row here.
 */
export const VERIFICATION_LOG: readonly VerificationRecord[] = [
  {
    passageId: "pg-restructure-2024",
    findingKey: "f-restructure-2024",
    status: "corrected",
    sourceUrl: ARCHIVE("000163982524000049", "ptonpressreleaserestructur.htm"),
    accession: "0001639825-24-000049",
    filedAt: "2024-05-02",
    checkedAt: EVIDENCE_RETRIEVED_AT,
    note:
      "The underlying fact is real; the previous quote and attribution were not. The prior excerpt (“a reduction of its global workforce by approximately 15 percent, or approximately 400 employees”) does not appear in any Peloton filing, and the prior locator named Item 2.05 — this 8-K reports Items 2.02, 7.01 and 9.01, with the restructuring furnished as Exhibit 99.2 under Item 7.01. Replaced with the exact bullet from Exhibit 99.2.",
  },
  {
    passageId: "pg-ceo-resign-2024",
    findingKey: "f-ceo-2024",
    status: "corrected",
    sourceUrl: ARCHIVE("000163982524000056", "pton-20240427.htm"),
    accession: "0001639825-24-000056",
    filedAt: "2024-05-02",
    checkedAt: EVIDENCE_RETRIEVED_AT,
    note:
      "Real event, wrong quote and wrong filing. The departure is disclosed in a DIFFERENT 8-K from the restructuring one — same filing date, separate accession — so the previous claim that it was “the same filing” was false. Replaced with the exact Item 5.02 sentence.",
  },
  {
    passageId: "pg-ceo-transition-2024",
    findingKey: "f-ceo-2024",
    status: "verified",
    sourceUrl: ARCHIVE("000163982524000056", "pton-20240427.htm"),
    accession: "0001639825-24-000056",
    filedAt: "2024-05-02",
    checkedAt: EVIDENCE_RETRIEVED_AT,
    note:
      "Added so the finding's claim about the CEO and President role is carried by its own quoted span rather than inferred from the resignation sentence. Matched character-for-character in Item 5.02.",
  },
  {
    passageId: "pg-restructure-2022",
    findingKey: "f-restructure-2022",
    status: "corrected",
    sourceUrl: ARCHIVE("000163982522000007", "pressreleaseannouncingrest.htm"),
    accession: "0001639825-22-000007",
    filedAt: "2022-02-08",
    checkedAt: EVIDENCE_RETRIEVED_AT,
    note:
      "The 2,800-position figure is real; the previous sentence was a paraphrase that also folded in the CEO transition, which this document does not state in those terms. Locator corrected from Item “2.05 / 5.02” to Item 7.01 / Exhibit 99.2.",
  },
  {
    passageId: "pg-ceo-2022",
    findingKey: "f-restructure-2022",
    status: "corrected",
    sourceUrl: ARCHIVE("000163982522000014", "pton-20220205.htm"),
    accession: "0001639825-22-000014",
    filedAt: "2022-02-08",
    checkedAt: EVIDENCE_RETRIEVED_AT,
    note:
      "Split out of the merged 2022 quote. The CEO transition is disclosed under Item 5.02 of a separate 8-K filed the same day. Matched character-for-character.",
  },
  {
    passageId: "pg-indebtedness-fy2026",
    findingKey: "f-indebtedness",
    status: "corrected",
    sourceUrl: ARCHIVE("000163982526000038", "pton-20260630.htm"),
    accession: "0001639825-26-000038",
    filedAt: "2026-08-06",
    checkedAt: EVIDENCE_RETRIEVED_AT,
    note:
      "The previous quote was unverifiable: EDGAR full-text search for “substantial level of indebtedness” across this filer returns zero hits in any form, so no such sentence exists in any Peloton filing. Replaced with a real, quantified sentence from the indebtedness risk factor in the latest 10-K — which also moves the citation off the stale FY2024 report onto the current one.",
  },
  {
    passageId: "pg-oews-nyc-2025",
    findingKey: "f-oews",
    status: "corrected",
    sourceUrl: "https://www.bls.gov/oes/special-requests/oesm25ma.zip",
    accession: null,
    filedAt: "2026-05-15",
    checkedAt: EVIDENCE_RETRIEVED_AT,
    note:
      "Both prior figures were wrong. The claimed May 2024 mean of $166,010 and 90th percentile of $239,200 match neither release: May 2024 is $161,090 / $220,780 and May 2025 is $165,870 / $224,590. Corrected to the current May 2025 row, read from MSA_M2025_dl.xlsx. Correcting the number reverses the comparison — recurring cash of $229,600 is ABOVE the 90th percentile, not below — so the statement was rewritten and now agrees with its own title. The area title is also “New York-Newark-Jersey City, NY-NJ”, not “NY-NJ-PA”, under the 2023 OMB delineations.",
  },
  {
    passageId: null,
    findingKey: "f-uncited-control",
    status: "reclassified",
    sourceUrl: "",
    accession: null,
    filedAt: null,
    checkedAt: EVIDENCE_RETRIEVED_AT,
    note:
      "Carried provenance “public_real” with no passage and no source. It is a renderer control, not evidence; reclassified to “simulated” and reworded. The drop rule it exists to test is unaffected.",
  },
];
