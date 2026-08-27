import type { SourceSnapshot } from "@/evidence/snapshot";
import { makeSnapshot } from "@/evidence/snapshot";
import type { TickerRecord } from "../entity";
import type { EdgarFiling } from "../types";

/**
 * VERBATIM CAPTURES OF REAL SEC FILINGS.
 *
 * Every excerpt below was normalized with `htmlToPlainText` from the primary
 * document at the `canonicalUri` recorded with it. Nothing here is written by
 * us: each span can be re-fetched from EDGAR by accession number and diffed.
 * That is why `retrievalMode: "captured"` still classifies as `public_real`,
 * and why the WARN fixtures — which we DID author — do not.
 *
 * These exist so the test suite and the offline demo exercise the real
 * detectors against real filing language with no network and no API key.
 */
export interface EdgarFixture {
  readonly filing: EdgarFiling;
  readonly content: string;
}

export const EDGAR_FIXTURES: readonly EdgarFixture[] = [
  {
    filing: {
      accessionNumber: "0000050863-26-000083",
      cik: "0000050863",
      companyName: "INTEL CORPORATION",
      form: "8-K",
      filingDate: "2026-04-24",
      reportDate: "2026-04-24",
      primaryDocument: "intc-20260424.htm",
      items: [],
      documentUrl: "https://www.sec.gov/Archives/edgar/data/50863/000005086326000083/intc-20260424.htm",
    },
    content: [
      "Indicate by check mark whether the registrant is an emerging growth company as defined in Rule 405 of the Securities Act of 1933 (§230.405 of this chapter) or Rule 12b-2 of the Securities Exchange Act of 1934 (§240.12b-2 of this chapter).",
      "Emerging growth company ☐",
      "If an emerging growth company, indicate by check mark if the registrant has elected not to use the extended transition period for complying with any new or revised financial accounting standards provided pursuant to Section 13(a) of the Exchange Act. ¨",
      "Item 5.02 Departure of Directors or Certain Officers; Election of Directors; Appointment of Certain Officers; Compensatory Arrangements of Certain Officers.",
      "On April 24,2026, Scott Gawel, Corporate Vice President and Chief Accounting Officer of Intel Corporation (the \"Company\"), resigned from the position of principal accounting officer, effective immediately, to pursue another career opportunity. At such time, Mr. David A. Zinsner, Executive Vice President and Chief Financial Officer of the Company, assumed the role of principal accounting officer in addition to his existing role as principal financial officer.",
      "Item 9.01 Financial Statements and Exhibits.",
      "(d) Exhibits.",
      "The following exhibits are provided as part of this report:",
      "Exhibit Number",
      "Description",
      "104",
      "Cover Page Interactive Data File, formatted in Inline XBRL and included as Exhibit 101.",
      "SIGNATURES",
      "Pursuant to the requirements of the Securities Exchange Act of 1934, the registrant has duly caused this report to be signed on its behalf by the undersigned hereunto duly authorized.",
      "INTEL CORPORATION",
      "(Registrant)",
      "Date:",
      "April 24, 2026",
      "By:",
      "/s/ David Zinsner",
      "David Zinsner",
      "Executive Vice President and Chief Financial Officer"
    ].join("\n"),
  },
  {
    filing: {
      accessionNumber: "0000050863-26-000069",
      cik: "0000050863",
      companyName: "INTEL CORPORATION",
      form: "8-K",
      filingDate: "2026-04-03",
      reportDate: "2026-04-03",
      primaryDocument: "intc-20260330.htm",
      items: [],
      documentUrl: "https://www.sec.gov/Archives/edgar/data/50863/000005086326000069/intc-20260330.htm",
    },
    content: [
      "Indicate by check mark whether the registrant is an emerging growth company as defined in Rule 405 of the Securities Act of 1933 (§230.405 of this chapter) or Rule 12b-2 of the Securities Exchange Act of 1934 (§240.12b-2 of this chapter).",
      "Emerging growth company ☐",
      "If an emerging growth company, indicate by check mark if the registrant has elected not to use the extended transition period for complying with any new or revised financial accounting standards provided pursuant to Section 13(a) of the Exchange Act. ¨",
      "Item 5.02 Departure of Directors or Certain Officers; Election of Directors; Appointment of Certain Officers; Compensatory Arrangements of Certain Officers.",
      "On March 30,2026, Intel Corporation determined that April Miller Boise, Intel’s Executive Vice President and Chief Legal Officer, will separate from Intel effective as of June 1, 2026. Upon her departure on June 1, 2026, Ms. Miller Boise will be entitled to severance benefits in accordance with the terms and conditions of the Intel Corporation Executive Severance Plan, as previously disclosed, in exchange for a release of claims in favor of Intel.",
      "Item 9.01 Financial Statements and Exhibits.",
      "(d) Exhibits.",
      "The following exhibits are provided as part of this report:",
      "Exhibit Number",
      "Description",
      "104",
      "Cover Page Interactive Data File, formatted in Inline XBRL and included as Exhibit 101.",
      "SIGNATURES",
      "Pursuant to the requirements of the Securities Exchange Act of 1934, the registrant has duly caused this report to be signed on its behalf by the undersigned hereunto duly authorized.",
      "INTEL CORPORATION",
      "(Registrant)",
      "Date:",
      "April 3, 2026",
      "By:",
      "/s/ David Zinsner",
      "David Zinsner",
      "Executive Vice President and Chief Financial Officer"
    ].join("\n"),
  },
  {
    filing: {
      accessionNumber: "0000050863-26-000157",
      cik: "0000050863",
      companyName: "INTEL CORPORATION",
      form: "10-Q",
      filingDate: "2026-07-24",
      reportDate: "2026-07-24",
      primaryDocument: "intc-20260627.htm",
      items: [],
      documentUrl: "https://www.sec.gov/Archives/edgar/data/50863/000005086326000157/intc-20260627.htm",
    },
    content: [
      "Employee severance and benefit arrangements",
      "$",
      "161",
      "$",
      "1,466",
      "$",
      "235",
      "$",
      "1,607",
      "Litigation charges and other",
      "7",
      "8",
      "38",
      "20",
      "Asset impairment charges",
      "2",
      "416",
      "3,967",
      "419",
      "Total restructuring and other charges",
      "$",
      "170",
      "$",
      "1,890",
      "$",
      "4,240",
      "$",
      "2,046",
      "In the second quarter of 2025, we announced and commenced the 2025 Restructuring Plan, which was subsequently approved and committed to by our management. This initiative is intended to lower expenses, streamline our organizational structure and reduce management layers across functions while reallocating resources toward our core client and server businesses by reducing lower-priority programs and initiatives. Restructuring charges are primarily comprised of employee severance and benefit arrangements, non-cash asset impairment and accelerated depreciation charges resulting from exit activities, as well as impairment charges relating to real estate exits and consolidations. These charges were excluded from our operating segments' results and included as \"corporate unallocated expenses\" within the restructuring and other charges category presented in \"Note 2: Operating Segments\" within Notes to Consolidated Condensed Financial Statements. The total expected and cumulative cost of the 2025 Restructuring Plan as of June 27, 2026 was $ 2.2 billion. Any changes to our estimates or timing will be reflected in our results of operations in future periods. The substantial majority of actions pursuant to the 2025 Restructuring Plan were completed in 2025 with the remainder expected to be completed in 2026.",
      "In the third quarter of 2024, the 2024 Restructuring Plan was announced and a series of cost and capital reduction initiatives were implemented. We have incurred total charges of approximately $ 3.2 billion under the 2024 Restructuring Plan, which is expected to be completed in 2026.",
      "Financial Statements",
      "Notes to Financial Statements",
      "15",
      "Table of Contents",
      "Employee severance and benefit arrangements included charges of $ 161 million and $ 235 million during the three and six months ended June 27, 2026, respectively, primarily resulting from charges related to the 2025 Restructuring Plan. Other charges incurred during the three and six months ended June 27, 2026 related to the 2024 Restructuring Plan. During the three months ended June 28, 2025, charges of $ 1.4 billion related to the 2025 Restructuring Plan, while the remaining charges incurred during the three and six months ended June 28, 2025 primarily related to the 2024 Restructuring Plan.",
      "Restructuring activities related to employee severance and benefit arrangements under the 2025 Restructuring Plan were as follows:",
      "(In Millions)",
      "2025 Restructuring Plan",
      "Accrued balance as of December 27, 2025",
      "$",
      "417",
      "Accruals and adjustments",
      "173",
      "Cash payments",
      "( 288 )",
      "Accrued restructuring balance as of June 27, 2026",
      "$",
      "302",
      "The accrued restructuring balance as of June 27, 2026 and December 27, 2025 was recorded as a current liability within accrued compensation and benefits on the Consolidated Condensed Balance Sheets.",
      "Asset impairment charges incurred in the first six months of 2026 were related to non-cash goodwill impairment charges of $ 3.9 billion (see \"Note 10: Goodwill\" within Notes to Consolidated Condensed Financial Statements). In the first six months of 2025, we incurred non-cash charges associated with the 2025 Restructuring Plan resulting from the exit of certain non-core lines of business and the consolidation and exit of certain real estate properties.",
      "Note 7 :",
      "Income Taxes",
      "Three Months Ended"
    ].join("\n"),
  },
  {
    filing: {
      accessionNumber: "0001651562-26-000055",
      cik: "0001651562",
      companyName: "COURSERA, INC.",
      form: "8-K",
      filingDate: "2026-07-06",
      reportDate: "2026-07-06",
      primaryDocument: "cour-20260706.htm",
      items: [],
      documentUrl: "https://www.sec.gov/Archives/edgar/data/1651562/000165156226000055/cour-20260706.htm",
    },
    content: [
      "If an emerging growth company, indicate by check mark if the registrant has elected not to use the extended transition period for complying with any new or revised financial accounting standards provided pursuant to Section 13(a) of the Exchange Act. o",
      "Item 2.05 Costs Associated with Exit or Disposal Activities.",
      "As previously disclosed, on May 11, 2026, Coursera, Inc. (the “Company,” “we,” “us,” or “our”) completed its combination with Udemy, Inc. (“Udemy”), pursuant to that certain Agreement and Plan of Merger, dated as of December 17, 2025 (the “Merger Agreement”), by and among Udemy, the Company, and Chess Merger Sub, Inc., a wholly owned subsidiary of the Company (“Merger Sub”). Pursuant to the terms of the Merger Agreement, Merger Sub merged with and into Udemy (the “Merger”), with Udemy continuing as the surviving corporation and as a wholly owned subsidiary of the Company.",
      "In connection with the Merger and the Company’s previously disclosed integration and synergy plans, on July 6, 2026, the Company committed to a workforce reduction plan intended to align its cost structure, operating model, and personnel needs with its business objectives and operational priorities.",
      "The Company estimates it will incur expenses of approximately $8 million to $11 million in connection with this workforce reduction plan, consisting primarily of termination benefits to the impacted employees, including severance payments and healthcare benefits. We expect substantially all of these charges to be cash expenditures incurred during the third and fourth quarters of 2026. Stock-based compensation expenses associated with the workforce reduction plan are not expected to be material.",
      "Potential position eliminations are subject to local law and consultation requirements, which may extend this process beyond 2026 in certain cases. The charges that we expect to incur are subject to a number of assumptions, including local law requirements in various jurisdictions, and actual expenses may differ materially from the estimates disclosed above.",
      "The workforce reduction plan described in this Current Report on Form 8-K is limited to the actions and estimated costs associated with that plan. As previously disclosed as part of the Company’s supplemental post-merger modeling call on June 23, 2026, the Company is also pursuing broader operational efficiency and synergy initiatives in connection with the Merger that may result in additional costs and benefits beyond those described herein. The Company will provide disclosures related to costs associated with such initiatives in future periodic reports, as appropriate.",
      "Cautionary Note Regarding Forward-Looking Statements",
      "This Current Report on Form 8-K includes “forward-looking statements” within the meaning of the “safe harbor” provisions of the United States Private Securities Litigation Reform Act of 1995. Any statements contained in this communication that are not statements of historical facts may be deemed to be forward-looking statements. In some cases, you can identify forward-looking statements by terms such as: “accelerate,” “anticipate,” “believe,” “can,” “continue,” “could,” “demand,” “design,” “estimate,” “expand,” “expect,” “intend,” “may,” “might,” “mission,” “need,” “objective,” “ongoing,” “outlook,” “plan,” “potential,” “predict,” “project,” “should,” “target,” “will,” “would,” or the negative of these terms, or other comparable terminology intended to identify statements about the future. These forward-looking statements include, but are not limited to, those related to the expected costs and benefits associated with the workforce reduction plan, the expected charges related to the workforce reduction plan and the timing thereof, the Company’s timeline for the completion of the workforce reduction plan, the Company’s integration and synergy targets, and the Company’s pursuit of broader operational efficiency and synergy initiatives in connection with the Merger and the costs, benefits and disclosure thereof. These forward-looking statements are based on the Company’s current expectations and inherently involve significant risks and uncertainties, including those described in the Company’s most recently filed annual and quarterly reports on Forms 10-K and 10-Q and subsequent filings and as detailed from time to time in its SEC filings. Therefore, the Company’s actual results could differ materially from those expressed, implied or forecast in any such forward-looking statements. Such forward-looking statements relate only to events as of the date of this Current Report on Form 8-K. Except as required by law, the Company undertakes no duty or obligation to update any forward-looking statements contained in this Current Report on Form 8-K."
    ].join("\n"),
  },
  {
    filing: {
      accessionNumber: "0001437749-26-010356",
      cik: "0001377149",
      companyName: "CAREVIEW COMMUNICATIONS INC",
      form: "10-K",
      filingDate: "2026-03-30",
      reportDate: "2026-03-30",
      primaryDocument: "crvw20251231_10k.htm",
      items: [],
      documentUrl: "https://www.sec.gov/Archives/edgar/data/1377149/000143774926010356/crvw20251231_10k.htm",
    },
    content: [
      "We do not expect that the adoption of any recent accounting pronouncements will have a material impact on our accompanying consolidated financial statements.",
      "NOTE 3 – GOING CONCERN, LIQUIDITY AND MANAGMENTS PLANS",
      "Accounting standards require management to evaluate our ability to continue as a going concern for a period of one year after the date of the filing of this Form 10 -K (“evaluation period”). In evaluating the Company’s ability to continue as a going concern, Management considers the conditions and events that raise substantial doubt about the Company’s ability to continue as a going concern for a period of twelve months after the Company issues its financial statements. For the year ended December 31, 2025 , Management considers the Company’s current financial condition and liquidity sources, including current funds available, forecasted future cash flows, and the Company’s conditional and unconditional obligations due within 12 months of the date these financial statements are issued.",
      "The Company is subject to risks like those of healthcare technology companies whereby revenues are generated based on both sales-based and subscription-based models, which assume dependence on key individuals, uncertainty of product development, generation of revenues, positive cash flow, dependence on outside sources of capital, risks associated with research, development, and successful testing of its products, successful protection of intellectual property, ability to maintain and grow its customer base, and susceptibility to infringement on the proprietary rights of others. The attainment of profitable operations is dependent on future events, including obtaining adequate financing to fulfill the Company’s growth and operating activities and generating a level of revenues adequate to support the Company’s cost structure.",
      "As of the year ended December 31, 2025 , the Company's net losses and working capital deficit of $ 43,481,413 raise substantial doubt about its ability to continue as a going concern. Management has evaluated the significance of the conditions described above in relation to the Company’s ability to meet its obligations and concluded that, without additional funding, the Company will not have sufficient funds to meet its obligations within one year from the date the consolidated financial statements were issued. While management will look to continue funding operations by increased sales volumes and raising additional capital from sources such as sales of its debt or equity securities or loans to meet operating cash requirements, there is no assurance that management’s plans will be successful. Based on these factors, management has concluded that there is substantial doubt about the Company's ability to continue as a going concern."
    ].join("\n"),
  },
];


/**
 * Fixture capture timestamp. Fixed, not `new Date()`, so snapshot hashes and
 * every downstream id are byte-stable across runs.
 */
export const FIXTURE_CAPTURED_AT = "2026-08-27T00:00:00.000Z";

let cached: readonly SourceSnapshot[] | null = null;

/** Built lazily: no work, and certainly no network, at import time. */
export function loadEdgarFixtureSnapshots(): readonly SourceSnapshot[] {
  if (cached) return cached;
  cached = EDGAR_FIXTURES.map((f) =>
    makeSnapshot({
      key: `sec-edgar:${f.filing.cik}:${f.filing.accessionNumber}`,
      kind: "sec_edgar",
      canonicalUri: f.filing.documentUrl,
      publisher: "U.S. Securities and Exchange Commission (EDGAR)",
      publishedAt: f.filing.filingDate,
      content: f.content,
      retrievalMode: "captured",
      fetchedAt: FIXTURE_CAPTURED_AT,
    }),
  );
  return cached;
}

export function fixtureFilings(): readonly EdgarFiling[] {
  return EDGAR_FIXTURES.map((f) => f.filing);
}

/** A subset of the SEC's company_tickers.json, verbatim, for offline resolution. */
export const FIXTURE_TICKERS: readonly TickerRecord[] = [
  { cik_str: 320193, ticker: "AAPL", title: "Apple Inc." },
  { cik_str: 796343, ticker: "ADBE", title: "ADOBE INC." },
  { cik_str: 2488, ticker: "AMD", title: "ADVANCED MICRO DEVICES INC" },
  { cik_str: 1018724, ticker: "AMZN", title: "AMAZON COM INC" },
  { cik_str: 1596532, ticker: "ANET", title: "Arista Networks, Inc." },
  { cik_str: 1730168, ticker: "AVGO", title: "Broadcom Inc." },
  { cik_str: 1651562, ticker: "COUR", title: "Coursera, Inc." },
  { cik_str: 1108524, ticker: "CRM", title: "Salesforce, Inc." },
  { cik_str: 1377149, ticker: "CRVW", title: "CareView Communications Inc" },
  { cik_str: 1561550, ticker: "DDOG", title: "Datadog, Inc." },
  { cik_str: 1261333, ticker: "DOCU", title: "DOCUSIGN, INC." },
  { cik_str: 1652044, ticker: "GOOGL", title: "Alphabet Inc." },
  { cik_str: 51143, ticker: "IBM", title: "INTERNATIONAL BUSINESS MACHINES CORP" },
  { cik_str: 50863, ticker: "INTC", title: "INTEL CORP" },
  { cik_str: 1759509, ticker: "LYFT", title: "Lyft, Inc." },
  { cik_str: 1441816, ticker: "MDB", title: "MongoDB, Inc." },
  { cik_str: 1326801, ticker: "META", title: "Meta Platforms, Inc." },
  { cik_str: 789019, ticker: "MSFT", title: "MICROSOFT CORP" },
  { cik_str: 723125, ticker: "MU", title: "MICRON TECHNOLOGY INC" },
  { cik_str: 1477333, ticker: "NET", title: "Cloudflare, Inc." },
  { cik_str: 1373715, ticker: "NOW", title: "ServiceNow, Inc." },
  { cik_str: 1045810, ticker: "NVDA", title: "NVIDIA CORP" },
  { cik_str: 1660134, ticker: "OKTA", title: "Okta, Inc." },
  { cik_str: 1341439, ticker: "ORCL", title: "ORACLE CORP" },
  { cik_str: 1327567, ticker: "PANW", title: "Palo Alto Networks Inc" },
  { cik_str: 1321655, ticker: "PLTR", title: "Palantir Technologies Inc." },
  { cik_str: 804328, ticker: "QCOM", title: "QUALCOMM INC/DE" },
  { cik_str: 1594805, ticker: "SHOP", title: "SHOPIFY INC." },
  { cik_str: 1640147, ticker: "SNOW", title: "Snowflake Inc." },
  { cik_str: 1650372, ticker: "TEAM", title: "Atlassian Corp" },
  { cik_str: 1447669, ticker: "TWLO", title: "TWILIO INC" },
  { cik_str: 97476, ticker: "TXN", title: "TEXAS INSTRUMENTS INC" },
  { cik_str: 1543151, ticker: "UBER", title: "Uber Technologies, Inc" },
  { cik_str: 1327811, ticker: "WDAY", title: "Workday, Inc." },
  { cik_str: 1585521, ticker: "ZM", title: "Zoom Communications, Inc." },
];
