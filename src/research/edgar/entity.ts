/**
 * ENTITY RESOLUTION IS A SHARED UPSTREAM NODE.
 *
 * Every downstream research agent must consume ONE CanonicalEmployer produced
 * here. If the company-health agent resolves "Acme" and the comp agent resolves
 * "Acme Holdings" independently, the brief silently mixes two companies and
 * nothing in the pipeline notices. So resolution happens once, before fan-out,
 * and `assertSameEmployer` is available to any join that wants to prove it.
 */
export type EmployerResolutionMethod =
  | "ticker"
  | "exact_name"
  | "alias"
  | "fuzzy"
  | "unresolved";

export interface CanonicalEmployer {
  /** The one identifier the whole run keys on. */
  readonly employerId: string;
  readonly inputName: string;
  readonly legalName: string;
  /** Zero-padded 10-digit CIK, or null when the employer is not an SEC filer. */
  readonly cik: string | null;
  readonly tickers: readonly string[];
  readonly method: EmployerResolutionMethod;
  readonly confidence: number;
  readonly isPublicFiler: boolean;
  /** Other candidates that scored close. Present so ambiguity is visible, not hidden. */
  readonly alternates: readonly { legalName: string; cik: string; score: number }[];
}

export interface TickerRecord {
  readonly cik_str: number | string;
  readonly ticker: string;
  readonly title: string;
}

export function padCik(cik: number | string): string {
  return String(cik).replace(/\D/g, "").padStart(10, "0");
}

const SUFFIXES = new Set([
  "inc", "incorporated", "corp", "corporation", "co", "company", "llc", "lp",
  "plc", "ltd", "limited", "holdings", "holding", "group", "sa", "nv", "ag",
  "the", "&", "and", "technologies", "technology",
]);

export function normalizeName(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[‘’“”]/g, "'")
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const kept = words.filter((w) => !SUFFIXES.has(w));
  return (kept.length > 0 ? kept : words).join(" ");
}

function score(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  if (b.startsWith(`${a} `) || a.startsWith(`${b} `)) return 0.82;
  if (b.includes(a) || a.includes(b)) return 0.7;
  const at = new Set(a.split(" "));
  const bt = new Set(b.split(" "));
  let shared = 0;
  for (const t of at) if (bt.has(t)) shared += 1;
  const union = new Set([...at, ...bt]).size;
  return union === 0 ? 0 : (shared / union) * 0.6;
}

export interface EmployerIndex {
  readonly byTicker: ReadonlyMap<string, TickerRecord>;
  readonly byNormalizedName: ReadonlyMap<string, TickerRecord>;
  readonly all: readonly TickerRecord[];
}

export function buildEmployerIndex(records: readonly TickerRecord[]): EmployerIndex {
  const byTicker = new Map<string, TickerRecord>();
  const byNormalizedName = new Map<string, TickerRecord>();
  for (const r of records) {
    const t = r.ticker.trim().toUpperCase();
    if (t && !byTicker.has(t)) byTicker.set(t, r);
    const n = normalizeName(r.title);
    if (n && !byNormalizedName.has(n)) byNormalizedName.set(n, r);
  }
  return { byTicker, byNormalizedName, all: records };
}

/** SEC's company_tickers.json is an object keyed by row index, not an array. */
export function parseCompanyTickers(json: string): TickerRecord[] {
  const parsed: unknown = JSON.parse(json);
  const rows = Array.isArray(parsed) ? parsed : Object.values(parsed as Record<string, unknown>);
  const out: TickerRecord[] = [];
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    const r = row as Partial<TickerRecord>;
    if (r.cik_str === undefined || typeof r.ticker !== "string" || typeof r.title !== "string") continue;
    out.push({ cik_str: r.cik_str, ticker: r.ticker, title: r.title });
  }
  return out;
}

export const UNRESOLVED_PRIVATE_REASON =
  "No SEC filer matches this employer name. Private companies have no EDGAR presence; " +
  "the absence of filings is not a signal about the company.";

export function unresolvedEmployer(inputName: string): CanonicalEmployer {
  const slug = normalizeName(inputName).replace(/\s+/g, "-") || "unknown";
  return {
    employerId: `private:${slug}`,
    inputName,
    legalName: inputName.trim(),
    cik: null,
    tickers: [],
    method: "unresolved",
    confidence: 0,
    isPublicFiler: false,
    alternates: [],
  };
}

export interface ResolveOptions {
  /** Below this, we return an unresolved employer rather than guess. */
  readonly minFuzzyScore?: number;
  readonly tickerHint?: string | null;
}

export function resolveEmployerFromIndex(
  inputName: string,
  index: EmployerIndex,
  options: ResolveOptions = {},
): CanonicalEmployer {
  const minFuzzy = options.minFuzzyScore ?? 0.8;
  const trimmed = inputName.trim();
  if (!trimmed) return unresolvedEmployer(inputName);

  const hint = options.tickerHint?.trim().toUpperCase();
  if (hint) {
    const rec = index.byTicker.get(hint);
    if (rec) return fromRecord(inputName, rec, index, "ticker", 1);
  }

  const asTicker = trimmed.toUpperCase();
  if (/^[A-Z.-]{1,6}$/.test(asTicker)) {
    const rec = index.byTicker.get(asTicker);
    if (rec) return fromRecord(inputName, rec, index, "ticker", 0.98);
  }

  const norm = normalizeName(trimmed);
  const exact = index.byNormalizedName.get(norm);
  if (exact) return fromRecord(inputName, exact, index, "exact_name", 0.97);

  let best: { rec: TickerRecord; s: number } | null = null;
  const scored: { legalName: string; cik: string; score: number }[] = [];
  for (const rec of index.all) {
    const s = score(norm, normalizeName(rec.title));
    if (s <= 0.5) continue;
    scored.push({ legalName: rec.title, cik: padCik(rec.cik_str), score: s });
    if (!best || s > best.s) best = { rec, s };
  }
  scored.sort((a, b) => b.score - a.score);

  const winner = best;
  if (winner && winner.s >= minFuzzy) {
    const winnerCik = padCik(winner.rec.cik_str);
    const runnerUp = scored.find((c) => c.cik !== winnerCik);
    // A near-tie is ambiguity, not a match. Refuse rather than pick.
    if (runnerUp && winner.s - runnerUp.score < 0.05) {
      return { ...unresolvedEmployer(inputName), alternates: scored.slice(0, 5) };
    }
    return { ...fromRecord(inputName, winner.rec, index, "fuzzy", winner.s), alternates: scored.slice(1, 5) };
  }
  return { ...unresolvedEmployer(inputName), alternates: scored.slice(0, 5) };
}

function fromRecord(
  inputName: string,
  rec: TickerRecord,
  index: EmployerIndex,
  method: EmployerResolutionMethod,
  confidence: number,
): CanonicalEmployer {
  const cik = padCik(rec.cik_str);
  const tickers = index.all
    .filter((r) => padCik(r.cik_str) === cik)
    .map((r) => r.ticker.toUpperCase());
  return {
    employerId: `sec-cik:${cik}`,
    inputName,
    legalName: rec.title,
    cik,
    tickers: [...new Set(tickers)],
    method,
    confidence,
    isPublicFiler: true,
    alternates: [],
  };
}

export class EmployerMismatchError extends Error {
  constructor(a: string, b: string) {
    super(`employer mismatch across agents: ${a} vs ${b}`);
    this.name = "EmployerMismatchError";
  }
}

/** Any join may call this to prove two agents researched the same company. */
export function assertSameEmployer(a: CanonicalEmployer, b: CanonicalEmployer): void {
  if (a.employerId !== b.employerId) throw new EmployerMismatchError(a.employerId, b.employerId);
}
