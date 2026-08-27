/**
 * The published rate card, and the arithmetic the cost surfaces are derived from.
 *
 * IMPORTANT, and the cost page says it too: this deployment has no model key.
 * Nothing here was metered off a real invoice. Token counts are authored and the
 * dollar figures are MODELLED from the rates below, so they are internally
 * consistent with each other and with nothing else.
 *
 * Everything is integer micros. No float touches a cost.
 */
import type { ModelId } from "./types";

export interface ModelRate {
  /** Micros per input token. $5.00 / 1M tokens = 5 micros / token. */
  readonly inPerToken: bigint;
  readonly outPerToken: bigint;
  /** Cache reads bill at ~10% of the input rate. */
  readonly cachedNumerator: bigint;
  readonly cachedDenominator: bigint;
  readonly label: string;
}

export const RATE_CARD: Readonly<Record<ModelId, ModelRate>> = {
  "claude-opus-5": { inPerToken: 5n, outPerToken: 25n, cachedNumerator: 1n, cachedDenominator: 2n, label: "$5.00 / $25.00 per MTok" },
  "claude-opus-4-8": { inPerToken: 5n, outPerToken: 25n, cachedNumerator: 1n, cachedDenominator: 2n, label: "$5.00 / $25.00 per MTok" },
  "claude-sonnet-5": { inPerToken: 2n, outPerToken: 10n, cachedNumerator: 1n, cachedDenominator: 5n, label: "$2.00 / $10.00 per MTok" },
  "claude-haiku-4-5": { inPerToken: 1n, outPerToken: 5n, cachedNumerator: 1n, cachedDenominator: 10n, label: "$1.00 / $5.00 per MTok" },
};

/** Loaded coach cost. The binding constraint on this unit economic, not tokens. */
export const COACH_MICROS_PER_MINUTE = 1_550_000n; // $1.55/min — $93/hour fully loaded
export const RETRIEVAL_MICROS_PER_FETCH = 4_000n; // $0.004 — parse + bandwidth on a free public filing
export const OCR_MICROS_PER_PAGE = 12_000n; // $0.012

export const LIST_PRICE_MICROS = 299_000_000n; // $299 flat

export function modelCostMicros(
  model: ModelId,
  tokensIn: number,
  tokensOut: number,
  tokensCached: number,
): bigint {
  const r = RATE_CARD[model];
  const cached = (BigInt(tokensCached) * r.inPerToken * r.cachedNumerator) / r.cachedDenominator;
  return BigInt(tokensIn) * r.inPerToken + BigInt(tokensOut) * r.outPerToken + cached;
}

/**
 * Exact micro formatting. `formatUSD` from the domain rounds to whole dollars,
 * which erases every model cost on this console — a $0.17 run would read "$0".
 */
export function formatMicros(micros: bigint, dp = 2): string {
  if (dp < 0 || dp > 6) throw new RangeError("formatMicros: dp must be 0..6");
  const negative = micros < 0n;
  const magnitude = negative ? -micros : micros;
  const shift = 10n ** BigInt(6 - dp);
  const scaled = (magnitude + shift / 2n) / shift;
  const digits = scaled.toString().padStart(dp + 1, "0");
  const whole = digits.slice(0, digits.length - dp);
  const frac = dp > 0 ? `.${digits.slice(digits.length - dp)}` : "";
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "−" : ""}$${grouped}${frac}`;
}

/** Basis points, so the percentage never crosses a float either. */
export function marginBps(revenue: bigint, cost: bigint): number {
  if (revenue === 0n) return 0;
  const bps = ((revenue - cost) * 10_000n) / revenue;
  return Number(bps);
}

export function formatBps(bps: number): string {
  return `${(bps / 100).toFixed(1)}%`;
}

export function formatTokens(n: number): string {
  return new Intl.NumberFormat("en-US").format(n);
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  const m = Math.floor(s / 60);
  return `${m}m ${Math.round(s - m * 60)}s`;
}
