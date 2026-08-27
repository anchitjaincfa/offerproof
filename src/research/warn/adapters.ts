import type { SourceSnapshot } from "@/evidence/snapshot";
import { makeSnapshot } from "@/evidence/snapshot";
import { isNetworkDenied, SourceNetworkDeniedError } from "../edgar/http";
import { normalizeName } from "../edgar/entity";
import { WARN_FIXTURES } from "./fixtures";
import type {
  UsState,
  WarnAdapter,
  WarnAdapterAvailability,
  WarnNotice,
  WarnQuery,
} from "./types";

export const WARN_FIXTURE_CAPTURED_AT = "2026-08-27T00:00:00.000Z";

function matchesEmployer(notice: WarnNotice, employerName: string): boolean {
  const a = normalizeName(notice.employerName);
  const b = normalizeName(employerName);
  if (!a || !b) return false;
  return a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `) || a.includes(b) || b.includes(a);
}

/** Offline adapter over the synthetic dataset. Never touches the network. */
export function createFixtureWarnAdapter(state: UsState): WarnAdapter {
  const set = WARN_FIXTURES.find((s) => s.state === state);
  return {
    state,
    publisher: set?.publisher ?? `${state} (fixture)`,
    canonicalUri: set?.canonicalUri ?? "",
    availability(): WarnAdapterAvailability {
      return set ? { status: "available" } : { status: "unavailable", reason: `no fixture set for ${state}` };
    },
    async search(query: WarnQuery): Promise<readonly WarnNotice[]> {
      if (!set) return [];
      return set.notices
        .filter((n) => matchesEmployer(n, query.employerName))
        .filter((n) => (query.since ? n.noticeDate >= query.since : true))
        .slice()
        .sort((a, b) => (a.noticeDate < b.noticeDate ? 1 : -1));
    },
  };
}

/**
 * Placeholder for a real state adapter.
 *
 * It reports itself UNAVAILABLE rather than returning an empty list, because
 * "we did not look" and "we looked and found nothing" are different findings
 * and the brief must not conflate them.
 */
export function createUnwiredWarnAdapter(
  state: UsState,
  publisher: string,
  canonicalUri: string,
): WarnAdapter {
  return {
    state,
    publisher,
    canonicalUri,
    availability(): WarnAdapterAvailability {
      if (isNetworkDenied()) return { status: "unavailable", reason: "SOURCE_NETWORK=deny" };
      return { status: "unavailable", reason: `live ${state} WARN adapter not wired` };
    },
    async search(): Promise<readonly WarnNotice[]> {
      if (isNetworkDenied()) throw new SourceNetworkDeniedError(canonicalUri);
      throw new Error(`live ${state} WARN adapter not wired`);
    },
  };
}

export type WarnMode = "fixture" | "live";

export interface WarnRegistryOptions {
  readonly mode?: WarnMode;
  readonly states?: readonly UsState[];
}

export function createWarnRegistry(options: WarnRegistryOptions = {}): readonly WarnAdapter[] {
  const mode = options.mode ?? "fixture";
  const states = options.states ?? WARN_FIXTURES.map((s) => s.state);
  return states.map((state) => {
    if (mode === "fixture") return createFixtureWarnAdapter(state);
    const set = WARN_FIXTURES.find((s) => s.state === state);
    return createUnwiredWarnAdapter(state, set?.publisher ?? state, set?.canonicalUri ?? "");
  });
}

export interface WarnSearchResult {
  readonly notices: readonly WarnNotice[];
  readonly snapshots: readonly SourceSnapshot[];
  readonly statesQueried: readonly UsState[];
  readonly statesUnavailable: readonly { state: UsState; reason: string }[];
}

/**
 * A WARN notice becomes a snapshot exactly like a filing does, so passages
 * quote a frozen record rather than a live query result that may have changed.
 */
export function snapshotWarnNotice(notice: WarnNotice, publisher: string): SourceSnapshot {
  return makeSnapshot({
    key: `state-warn:${notice.state}:${notice.id}`,
    kind: "state_warn",
    canonicalUri: notice.sourceUrl,
    publisher,
    publishedAt: notice.noticeDate,
    content: notice.recordText,
    // Authored by us; `classifyProvenance` will mark it `simulated`.
    retrievalMode: "synthetic",
    fetchedAt: WARN_FIXTURE_CAPTURED_AT,
  });
}

export async function searchWarn(
  adapters: readonly WarnAdapter[],
  query: WarnQuery,
): Promise<WarnSearchResult> {
  const notices: WarnNotice[] = [];
  const snapshots: SourceSnapshot[] = [];
  const queried: UsState[] = [];
  const unavailable: { state: UsState; reason: string }[] = [];

  for (const adapter of adapters) {
    const availability = adapter.availability();
    if (availability.status === "unavailable") {
      unavailable.push({ state: adapter.state, reason: availability.reason });
      continue;
    }
    queried.push(adapter.state);
    const found = await adapter.search(query);
    for (const n of found) {
      notices.push(n);
      snapshots.push(snapshotWarnNotice(n, adapter.publisher));
    }
  }
  return { notices, snapshots, statesQueried: queried, statesUnavailable: unavailable };
}
