export interface EdgarFiling {
  readonly accessionNumber: string;
  readonly cik: string;
  readonly companyName: string;
  readonly form: string;
  readonly filingDate: string;
  readonly reportDate: string | null;
  readonly primaryDocument: string;
  /** 8-K item numbers, e.g. ["5.02","9.01"]. Empty for periodic reports. */
  readonly items: readonly string[];
  readonly documentUrl: string;
}

export interface FilingQuery {
  readonly forms?: readonly string[];
  readonly since?: string | null;
  readonly limit?: number;
}

export interface FullTextHit {
  readonly accessionNumber: string;
  readonly ciks: readonly string[];
  readonly displayNames: readonly string[];
  readonly form: string;
  readonly fileDate: string;
  readonly fileId: string;
  readonly items: readonly string[];
}

export type EdgarMode = "live" | "fixture";

export function accessionNoDashes(accession: string): string {
  return accession.replace(/-/g, "");
}

export function filingDocumentUrl(cik: string, accession: string, primaryDocument: string): string {
  const numericCik = String(Number.parseInt(cik, 10));
  return `https://www.sec.gov/Archives/edgar/data/${numericCik}/${accessionNoDashes(accession)}/${primaryDocument}`;
}

export function filingIndexUrl(cik: string, accession: string): string {
  const numericCik = String(Number.parseInt(cik, 10));
  return `https://www.sec.gov/Archives/edgar/data/${numericCik}/${accessionNoDashes(accession)}/${accession}-index.htm`;
}
