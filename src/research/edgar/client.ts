import type { SourceSnapshot } from "@/evidence/snapshot";
import { makeSnapshot } from "@/evidence/snapshot";
import {
  buildEmployerIndex,
  parseCompanyTickers,
  resolveEmployerFromIndex,
  type CanonicalEmployer,
  type EmployerIndex,
  type ResolveOptions,
  type TickerRecord,
} from "./entity";
import { createSecHttpClient, isNetworkDenied, SourceNetworkDeniedError, type SecHttpClient } from "./http";
import { htmlToPlainText } from "./text";
import {
  filingDocumentUrl,
  type EdgarFiling,
  type EdgarMode,
  type FilingQuery,
  type FullTextHit,
} from "./types";
import { fixtureFilings, FIXTURE_TICKERS, loadEdgarFixtureSnapshots } from "./fixtures";

export const COMPANY_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";
export const SUBMISSIONS_URL = (cik: string) => `https://data.sec.gov/submissions/CIK${cik}.json`;
export const COMPANY_FACTS_URL = (cik: string) =>
  `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`;
export const FULL_TEXT_SEARCH_URL = "https://efts.sec.gov/LATEST/search-index";

export interface EdgarClientOptions {
  /**
   * `fixture` never touches the network. `live` uses the SEC APIs, which need
   * NO API KEY — a descriptive User-Agent is the only requirement. When
   * SOURCE_NETWORK=deny, `live` throws rather than silently degrading: a
   * research pipeline that quietly swaps real evidence for fixtures is worse
   * than one that stops.
   */
  readonly mode?: EdgarMode;
  readonly http?: SecHttpClient;
  readonly fetchImpl?: typeof fetch;
  readonly userAgent?: string;
  readonly now?: () => Date;
}

export interface FullTextSearchQuery {
  readonly q: string;
  readonly forms?: readonly string[];
  readonly startDate?: string;
  readonly endDate?: string;
  readonly ciks?: readonly string[];
}

export class EdgarClient {
  private readonly mode: EdgarMode;
  private readonly http: SecHttpClient | null;
  private readonly now: () => Date;
  private tickerIndex: EmployerIndex | null = null;

  constructor(options: EdgarClientOptions = {}) {
    this.mode = options.mode ?? (isNetworkDenied() ? "fixture" : "live");
    this.now = options.now ?? (() => new Date());
    this.http =
      this.mode === "live"
        ? (options.http ??
          createSecHttpClient({ fetchImpl: options.fetchImpl, userAgent: options.userAgent }))
        : (options.http ?? null);
  }

  get retrievalMode(): EdgarMode {
    return this.mode;
  }

  private requireHttp(url: string): SecHttpClient {
    if (isNetworkDenied()) throw new SourceNetworkDeniedError(url);
    if (!this.http) throw new Error("EdgarClient: no HTTP client available in fixture mode");
    return this.http;
  }

  // ---------------------------------------------------------------- entities

  async loadTickerIndex(): Promise<EmployerIndex> {
    if (this.tickerIndex) return this.tickerIndex;
    let records: readonly TickerRecord[];
    if (this.mode === "fixture") {
      records = FIXTURE_TICKERS;
    } else {
      const res = await this.requireHttp(COMPANY_TICKERS_URL).get(COMPANY_TICKERS_URL);
      records = parseCompanyTickers(res.body);
    }
    this.tickerIndex = buildEmployerIndex(records);
    return this.tickerIndex;
  }

  /**
   * THE shared upstream node. Downstream agents take the returned
   * CanonicalEmployer; they must never re-resolve a name themselves.
   */
  async resolveEmployer(name: string, options: ResolveOptions = {}): Promise<CanonicalEmployer> {
    const index = await this.loadTickerIndex();
    return resolveEmployerFromIndex(name, index, options);
  }

  // ---------------------------------------------------------------- filings

  async listFilings(employer: CanonicalEmployer, query: FilingQuery = {}): Promise<readonly EdgarFiling[]> {
    if (!employer.cik) return [];
    const forms = query.forms ? new Set(query.forms.map((f) => f.toUpperCase())) : null;
    const since = query.since ?? null;
    const limit = query.limit ?? 40;

    const all =
      this.mode === "fixture"
        ? fixtureFilings().filter((f) => f.cik === employer.cik)
        : await this.fetchSubmissions(employer.cik);

    return all
      .filter((f) => (forms ? forms.has(f.form.toUpperCase()) : true))
      .filter((f) => (since ? f.filingDate >= since : true))
      .slice(0, limit);
  }

  private async fetchSubmissions(cik: string): Promise<readonly EdgarFiling[]> {
    const url = SUBMISSIONS_URL(cik);
    const res = await this.requireHttp(url).get(url);
    return parseSubmissions(res.body, cik);
  }

  async companyFacts(employer: CanonicalEmployer): Promise<unknown | null> {
    if (!employer.cik) return null;
    const url = COMPANY_FACTS_URL(employer.cik);
    const res = await this.requireHttp(url).get(url);
    return JSON.parse(res.body) as unknown;
  }

  async fullTextSearch(query: FullTextSearchQuery): Promise<readonly FullTextHit[]> {
    const url = new URL(FULL_TEXT_SEARCH_URL);
    url.searchParams.set("q", query.q);
    if (query.forms?.length) url.searchParams.set("forms", query.forms.join(","));
    if (query.startDate) url.searchParams.set("startdt", query.startDate);
    if (query.endDate) url.searchParams.set("enddt", query.endDate);
    if (query.ciks?.length) url.searchParams.set("ciks", query.ciks.join(","));
    const href = url.toString();
    const res = await this.requireHttp(href).get(href);
    return parseFullTextSearch(res.body);
  }

  // --------------------------------------------------------------- snapshots

  /**
   * STEP ONE: retrieve and freeze. This is the only step that touches the
   * network. Extraction (step two) is a pure function of the object returned
   * here, so every agent reads the same bytes.
   */
  async snapshotFiling(filing: EdgarFiling): Promise<SourceSnapshot> {
    const key = `sec-edgar:${filing.cik}:${filing.accessionNumber}`;
    if (this.mode === "fixture") {
      const found = loadEdgarFixtureSnapshots().find((s) => s.key === key);
      if (!found) throw new Error(`EdgarClient: no fixture snapshot for ${key}`);
      return found;
    }
    const url = filing.documentUrl || filingDocumentUrl(filing.cik, filing.accessionNumber, filing.primaryDocument);
    const res = await this.requireHttp(url).get(url);
    return makeSnapshot({
      key,
      kind: "sec_edgar",
      canonicalUri: url,
      publisher: "U.S. Securities and Exchange Commission (EDGAR)",
      publishedAt: filing.filingDate,
      content: htmlToPlainText(res.body),
      retrievalMode: "live",
      fetchedAt: this.now().toISOString(),
    });
  }

  async snapshotEmployerFilings(
    employer: CanonicalEmployer,
    query: FilingQuery = {},
  ): Promise<readonly SourceSnapshot[]> {
    const filings = await this.listFilings(employer, query);
    const out: SourceSnapshot[] = [];
    for (const filing of filings) out.push(await this.snapshotFiling(filing));
    return out;
  }
}

interface SubmissionsShape {
  name?: string;
  filings?: {
    recent?: {
      accessionNumber?: string[];
      form?: string[];
      filingDate?: string[];
      reportDate?: string[];
      primaryDocument?: string[];
      items?: string[];
    };
  };
}

export function parseSubmissions(json: string, cik: string): readonly EdgarFiling[] {
  const parsed = JSON.parse(json) as SubmissionsShape;
  const recent = parsed.filings?.recent;
  if (!recent?.accessionNumber) return [];
  const n = recent.accessionNumber.length;
  const out: EdgarFiling[] = [];
  for (let i = 0; i < n; i += 1) {
    const accession = recent.accessionNumber[i];
    const primaryDocument = recent.primaryDocument?.[i] ?? "";
    const reportDate = recent.reportDate?.[i] ?? "";
    out.push({
      accessionNumber: accession,
      cik,
      companyName: parsed.name ?? "",
      form: recent.form?.[i] ?? "",
      filingDate: recent.filingDate?.[i] ?? "",
      reportDate: reportDate.length > 0 ? reportDate : null,
      primaryDocument,
      items: (recent.items?.[i] ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      documentUrl: filingDocumentUrl(cik, accession, primaryDocument),
    });
  }
  return out;
}

interface FtsShape {
  hits?: { hits?: { _id?: string; _source?: Record<string, unknown> }[] };
}

export function parseFullTextSearch(json: string): readonly FullTextHit[] {
  const parsed = JSON.parse(json) as FtsShape;
  const hits = parsed.hits?.hits ?? [];
  return hits.map((h) => {
    const s = h._source ?? {};
    return {
      accessionNumber: String(s.adsh ?? ""),
      ciks: Array.isArray(s.ciks) ? (s.ciks as string[]) : [],
      displayNames: Array.isArray(s.display_names) ? (s.display_names as string[]) : [],
      form: String(s.form ?? ""),
      fileDate: String(s.file_date ?? ""),
      fileId: String(h._id ?? ""),
      items: Array.isArray(s.items) ? (s.items as string[]) : [],
    };
  });
}
