/**
 * SERVER-ONLY derivations.
 *
 * This module imports `node:crypto`, so it must never be pulled into a client
 * bundle. Every page under `src/app/(operator)` is a server component and reads
 * from here; the client components in `src/components/operator` are handed
 * finished strings and never import this file.
 *
 * Everything below is DERIVED, never authored twice. Run cost comes from the run
 * token counts and the rate card; engagement spend comes from the runs. There is
 * no second place for the numbers to disagree.
 */
import { createHash } from "node:crypto";
import {
  COACH_MICROS_PER_MINUTE,
  LIST_PRICE_MICROS,
  OCR_MICROS_PER_PAGE,
  RETRIEVAL_MICROS_PER_FETCH,
  formatMicros,
  marginBps,
  modelCostMicros,
} from "./rates";
import { ENGAGEMENTS, slaFor } from "./engagements";
import { runInputCanonical, runsForEngagement } from "./runs";
import { dossierFor } from "./brief";
import type { SlaBand } from "./engagements";
import type { Engagement, EngagementState, RunRow } from "./types";

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/** How a hash is shown in a table: enough to compare, short enough to read. */
export function shortHash(hex: string): string {
  return `${hex.slice(0, 8)}…${hex.slice(-6)}`;
}

/** The content hash an approval binds to. Whitespace-normalized, then hashed. */
export function briefContentHash(lines: readonly string[]): string {
  return sha256Hex(lines.map((l) => l.trim()).join("\n"));
}

export function runRowsFor(engagementId: string): readonly RunRow[] {
  const engagement = ENGAGEMENTS.find((e) => e.id === engagementId);
  if (!engagement) return [];
  return runsForEngagement(engagementId, engagement.startedAt).map((r) => ({
    ...r,
    inputHash: sha256Hex(runInputCanonical(r)),
    costMicros: modelCostMicros(r.modelServed, r.tokensIn, r.tokensOut, r.tokensCached),
  }));
}

/* ------------------------------------------------------------------ */
/* Unit economics                                                      */
/* ------------------------------------------------------------------ */

export interface CostRow {
  readonly engagementId: string;
  readonly employerName: string;
  readonly roleTitle: string;
  readonly state: EngagementState;
  readonly operator: string | null;
  readonly runCount: number;
  readonly failedRunCount: number;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly tokensCached: number;
  readonly llmMicros: bigint;
  readonly retrievalMicros: bigint;
  readonly coachMinutes: number;
  readonly coachMicros: bigint;
  /** Model plus retrieval only. This is what the brief asks the console to show. */
  readonly directMicros: bigint;
  /** Direct plus the coach minutes the engagement actually consumed. */
  readonly loadedMicros: bigint;
  readonly priceMicros: bigint;
  readonly marginDirectMicros: bigint;
  readonly marginLoadedMicros: bigint;
  readonly marginLoadedBps: number;
  readonly underwater: boolean;
  /** Spend to date on an engagement that is not finished. */
  readonly inFlight: boolean;
}

export function costRowFor(e: Engagement): CostRow {
  const runs = runRowsFor(e.id);
  const llmMicros = runs.reduce((acc, r) => acc + r.costMicros, 0n);
  const retrievalMicros =
    BigInt(e.retrievalFetches) * RETRIEVAL_MICROS_PER_FETCH + BigInt(e.ocrPages) * OCR_MICROS_PER_PAGE;
  const coachMicros = BigInt(e.coachMinutes) * COACH_MICROS_PER_MINUTE;
  const directMicros = llmMicros + retrievalMicros;
  const loadedMicros = directMicros + coachMicros;
  const price = e.priceMicros;
  return {
    engagementId: e.id,
    employerName: e.employerName,
    roleTitle: e.roleTitle,
    state: e.state,
    operator: e.operator,
    runCount: runs.filter((r) => r.state !== "queued").length,
    failedRunCount: runs.filter((r) => r.state === "failed").length,
    tokensIn: runs.reduce((a, r) => a + r.tokensIn, 0),
    tokensOut: runs.reduce((a, r) => a + r.tokensOut, 0),
    tokensCached: runs.reduce((a, r) => a + r.tokensCached, 0),
    llmMicros,
    retrievalMicros,
    coachMinutes: e.coachMinutes,
    coachMicros,
    directMicros,
    loadedMicros,
    priceMicros: price,
    marginDirectMicros: price - directMicros,
    marginLoadedMicros: price - loadedMicros,
    marginLoadedBps: marginBps(price, loadedMicros),
    underwater: loadedMicros > price,
    inFlight: e.state !== "closed",
  };
}

export function costRows(): readonly CostRow[] {
  return ENGAGEMENTS.map(costRowFor);
}

export interface CostTotals {
  readonly revenueMicros: bigint;
  readonly llmMicros: bigint;
  readonly retrievalMicros: bigint;
  readonly coachMicros: bigint;
  readonly loadedMicros: bigint;
  readonly marginLoadedMicros: bigint;
  readonly marginLoadedBps: number;
  readonly underwaterCount: number;
  readonly minutesToBreakEven: number;
}

export function costTotals(rows: readonly CostRow[]): CostTotals {
  const revenueMicros = BigInt(rows.length) * LIST_PRICE_MICROS;
  const llmMicros = rows.reduce((a, r) => a + r.llmMicros, 0n);
  const retrievalMicros = rows.reduce((a, r) => a + r.retrievalMicros, 0n);
  const coachMicros = rows.reduce((a, r) => a + r.coachMicros, 0n);
  const loadedMicros = llmMicros + retrievalMicros + coachMicros;
  return {
    revenueMicros,
    llmMicros,
    retrievalMicros,
    coachMicros,
    loadedMicros,
    marginLoadedMicros: revenueMicros - loadedMicros,
    marginLoadedBps: marginBps(revenueMicros, loadedMicros),
    underwaterCount: rows.filter((r) => r.underwater).length,
    minutesToBreakEven: Number(LIST_PRICE_MICROS / COACH_MICROS_PER_MINUTE),
  };
}

/* ------------------------------------------------------------------ */
/* Queue                                                               */
/* ------------------------------------------------------------------ */

export interface QueueRow {
  readonly id: string;
  readonly candidateRef: string;
  readonly employerName: string;
  readonly roleTitle: string;
  readonly level: string | null;
  readonly locationLabel: string;
  readonly state: EngagementState;
  readonly operator: string | null;
  readonly slaBand: SlaBand;
  readonly slaLabel: string;
  readonly slaMinutes: number;
  readonly slaNote: string | null;
  readonly elapsedFraction: number;
  readonly agentCostText: string;
  readonly agentCostMicrosText: string;
  readonly runCount: number;
  readonly failedRunCount: number;
  readonly noDataRunCount: number;
  readonly hasDraft: boolean;
  readonly note: string | null;
}

export function queueRows(): readonly QueueRow[] {
  return ENGAGEMENTS.map((e) => {
    const sla = slaFor(e);
    const runs = runRowsFor(e.id);
    const spend = runs.reduce((a, r) => a + r.costMicros, 0n);
    return {
      id: e.id,
      candidateRef: e.candidateRef,
      employerName: e.employerName,
      roleTitle: e.roleTitle,
      level: e.level,
      locationLabel: e.locationLabel,
      state: e.state,
      operator: e.operator,
      slaBand: sla.band,
      slaLabel: sla.label,
      slaMinutes: sla.minutesRemaining,
      slaNote: sla.stoppedNote,
      elapsedFraction: sla.elapsedFraction,
      agentCostText: formatMicros(spend, 2),
      agentCostMicrosText: spend.toString(),
      runCount: runs.filter((r) => r.state !== "queued").length,
      failedRunCount: runs.filter((r) => r.state === "failed").length,
      noDataRunCount: runs.filter((r) => r.state === "no_data").length,
      hasDraft: Boolean(dossierFor(e.id)),
      note: e.note,
    } satisfies QueueRow;
  });
}

/**
 * Queue order: the thing most likely to break the promise first. Breached before
 * critical, critical before warning, and everything whose clock has stopped at
 * the bottom regardless of how long ago it stopped.
 */
const BAND_RANK: Readonly<Record<SlaBand, number>> = {
  breached: 0,
  critical: 1,
  warning: 2,
  comfortable: 3,
  stopped: 4,
};

export function sortedQueueRows(): readonly QueueRow[] {
  return [...queueRows()].sort((a, b) => {
    const byBand = BAND_RANK[a.slaBand] - BAND_RANK[b.slaBand];
    return byBand !== 0 ? byBand : a.slaMinutes - b.slaMinutes;
  });
}
