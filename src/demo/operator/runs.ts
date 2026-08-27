import { CONTRACT_VERSION, POLICY_VERSION, PROMPT_VERSION } from "@/contracts/version";
import type { AgentKey, AgentRun, DagNode, ModelId, RunCitation, RunState } from "./types";

/* ------------------------------------------------------------------ */
/* The DAG                                                             */
/* ------------------------------------------------------------------ */

export interface AgentMeta {
  readonly label: string;
  readonly purpose: string;
  readonly model: ModelId;
  readonly dependsOn: readonly AgentKey[];
  readonly col: number;
  readonly row: number;
}

export const AGENT_META: Readonly<Record<AgentKey, AgentMeta>> = {
  offer_parser: {
    label: "Offer parser",
    purpose: "Reads the letter into ParsedOffer with a span for every field.",
    model: "claude-opus-5",
    dependsOn: [],
    col: 0,
    row: 2,
  },
  edgar_reader: {
    label: "EDGAR reader",
    purpose: "Pulls the employer filings and quotes material disclosures.",
    model: "claude-opus-5",
    dependsOn: ["offer_parser"],
    col: 1,
    row: 0,
  },
  warn_scanner: {
    label: "WARN scanner",
    purpose: "Checks state WARN registries for layoff notices.",
    model: "claude-haiku-4-5",
    dependsOn: ["offer_parser"],
    col: 1,
    row: 1,
  },
  news_scanner: {
    label: "News scanner",
    purpose: "GDELT sweep for leadership change and funding events.",
    model: "claude-haiku-4-5",
    dependsOn: ["offer_parser"],
    col: 1,
    row: 2,
  },
  band_estimator: {
    label: "Band estimator",
    purpose: "Maps role and geography onto a public pay series.",
    model: "claude-sonnet-5",
    dependsOn: ["offer_parser"],
    col: 1,
    row: 3,
  },
  equity_modeler: {
    label: "Equity modeller",
    purpose: "Builds the vesting curve from the stated tranches.",
    model: "claude-opus-5",
    dependsOn: ["offer_parser"],
    col: 1,
    row: 4,
  },
  strategist: {
    label: "Strategist",
    purpose: "Produces the StrategyDecision: verdict, lambda, per-axis asks.",
    model: "claude-opus-5",
    dependsOn: ["edgar_reader", "warn_scanner", "news_scanner", "band_estimator", "equity_modeler"],
    col: 2,
    row: 2,
  },
  brief_writer: {
    label: "Brief writer",
    purpose: "Narrates the decision. Writes no number it did not receive.",
    model: "claude-opus-5",
    dependsOn: ["strategist"],
    col: 3,
    row: 2,
  },
  red_team: {
    label: "Red team",
    purpose: "Strikes every claim that cannot be traced to a passage.",
    model: "claude-opus-5",
    dependsOn: ["brief_writer"],
    col: 4,
    row: 2,
  },
};

export const DAG_NODES: readonly DagNode[] = (Object.keys(AGENT_META) as AgentKey[]).map((k) => ({
  agentKey: k,
  label: AGENT_META[k].label,
  col: AGENT_META[k].col,
  row: AGENT_META[k].row,
}));

export const DAG_EDGES: readonly { readonly from: AgentKey; readonly to: AgentKey }[] = (
  Object.keys(AGENT_META) as AgentKey[]
).flatMap((to) => AGENT_META[to].dependsOn.map((from) => ({ from, to })));

/* ------------------------------------------------------------------ */
/* Passages                                                            */
/* ------------------------------------------------------------------ */

const PASSAGES: Readonly<Record<string, RunCitation>> = {
  psg_nw_10q_restructuring: {
    passageId: "psg_nw_10q_restructuring",
    sourceKey: "sec:nwhs:10-Q:2026-07-31",
    sourceKind: "sec_edgar",
    publisher: "U.S. Securities and Exchange Commission",
    canonicalUri:
      "https://www.sec.gov/Archives/edgar/data/0001842211/000184221126000041/nwhs-20260630.htm",
    locator: "Item 2 / Note 8 / p. 21",
    publishedAt: "2026-07-31",
    fetchedAt: "2026-08-25T17:41:00.000Z",
    provenance: "public_real",
    storedQuote:
      "During the three months ended June 30, 2026, the Company recorded restructuring charges of $14.2 million, primarily consisting of employee severance and facility exit costs.",
    sourceQuote:
      "During the three months ended June 30, 2026, the Company recorded restructuring charges of $14.2 million, primarily consisting of employee severance and facility exit costs.",
  },
  psg_nw_10q_workforce: {
    passageId: "psg_nw_10q_workforce",
    sourceKey: "sec:nwhs:10-Q:2026-07-31",
    sourceKind: "sec_edgar",
    publisher: "U.S. Securities and Exchange Commission",
    canonicalUri:
      "https://www.sec.gov/Archives/edgar/data/0001842211/000184221126000041/nwhs-20260630.htm",
    locator: "Item 2 / MD&A / p. 18",
    publishedAt: "2026-07-31",
    fetchedAt: "2026-08-25T17:41:00.000Z",
    provenance: "public_real",
    storedQuote: "a reduction in force affecting certain administrative functions",
    // The filer posted a corrected exhibit on 2026-08-26. The stored span no
    // longer matches the source, so every claim resting on it is blocked.
    sourceQuote: "a reduction in workforce affecting certain administrative and support functions",
  },
  psg_nw_bls_oews: {
    passageId: "psg_nw_bls_oews",
    sourceKey: "bls:oews:15-2051:14460:2025",
    sourceKind: "bls_oews",
    publisher: "U.S. Bureau of Labor Statistics",
    canonicalUri: "https://www.bls.gov/oes/current/oes152051.htm",
    locator: "OEWS 15-2051 / Boston-Cambridge-Newton MA-NH / 90th pct",
    publishedAt: "2025-05-01",
    fetchedAt: "2026-08-25T17:44:00.000Z",
    provenance: "public_real",
    storedQuote: "Annual 90th percentile wage: $196,430",
    sourceQuote: "Annual 90th percentile wage: $196,430",
  },
  psg_hr_8k_leadership: {
    passageId: "psg_hr_8k_leadership",
    sourceKey: "sec:hlrb:8-K:2026-08-11",
    sourceKind: "sec_edgar",
    publisher: "U.S. Securities and Exchange Commission",
    canonicalUri:
      "https://www.sec.gov/Archives/edgar/data/0001799208/000179920826000112/hlrb-8k-20260811.htm",
    locator: "Item 5.02",
    publishedAt: "2026-08-11",
    fetchedAt: "2026-08-25T19:52:00.000Z",
    provenance: "public_real",
    storedQuote:
      "On August 8, 2026, the Board of Directors accepted the resignation of the Company Chief Financial Officer, effective September 30, 2026.",
    sourceQuote:
      "On August 8, 2026, the Board of Directors accepted the resignation of the Company Chief Financial Officer, effective September 30, 2026.",
  },
  psg_mf_warn_il: {
    passageId: "psg_mf_warn_il",
    sourceKey: "warn:il:2026-06-19:meridian",
    sourceKind: "state_warn",
    publisher: "Illinois Department of Commerce and Economic Opportunity",
    canonicalUri: "https://dceo.illinois.gov/workforcedevelopment/warn.html",
    locator: "WARN listing / 2026-06-19 / Elk Grove Village, IL",
    publishedAt: "2026-06-19",
    fetchedAt: "2026-08-25T13:26:00.000Z",
    provenance: "public_real",
    storedQuote:
      "Meridian Freight Systems - 118 employees affected - separation date 2026-08-18 - Permanent closure of facility",
    sourceQuote:
      "Meridian Freight Systems - 118 employees affected - separation date 2026-08-18 - Permanent closure of facility",
  },
  psg_ab_10k_going_concern: {
    passageId: "psg_ab_10k_going_concern",
    sourceKey: "sec:ardb:10-K:2026-03-04",
    sourceKind: "sec_edgar",
    publisher: "U.S. Securities and Exchange Commission",
    canonicalUri:
      "https://www.sec.gov/Archives/edgar/data/0001651289/000165128926000019/ardb-20251231.htm",
    locator: "Item 7 / Liquidity / p. 54",
    publishedAt: "2026-03-04",
    fetchedAt: "2026-08-25T22:12:00.000Z",
    provenance: "public_real",
    storedQuote:
      "The Company expects its existing cash and cash equivalents to fund operations into the fourth quarter of 2027.",
    sourceQuote:
      "The Company expects its existing cash and cash equivalents to fund operations into the fourth quarter of 2027.",
  },
};

export function passage(id: string): RunCitation | undefined {
  return PASSAGES[id];
}

export const MISMATCH_CITATION: RunCitation = PASSAGES.psg_nw_10q_workforce;

/* ------------------------------------------------------------------ */
/* Run specifications                                                  */
/* ------------------------------------------------------------------ */

interface RunSpec {
  readonly agentKey: AgentKey;
  readonly state: RunState;
  readonly attempt?: number;
  readonly tokensIn?: number;
  readonly tokensOut?: number;
  readonly tokensCached?: number;
  readonly durationMs?: number;
  /** Minutes after the engagement started. */
  readonly startOffsetMin: number;
  readonly modelServed?: ModelId;
  readonly servedNote?: string;
  readonly noDataReason?: string;
  readonly error?: { readonly code: string; readonly message: string; readonly permanent: boolean };
  readonly citationIds?: readonly string[];
}

const FALLBACK_NOTE =
  "Requested claude-haiku-4-5. The first attempt stopped with stop_reason refusal (category frontier_llm) on a defence-robotics press item; the server-side fallback re-ran the same request and response.model came back as claude-opus-4-8. Billed at the fallback model rate.";

const SPECS: Readonly<Record<string, readonly RunSpec[]>> = {
  eng_7QK2: [
    { agentKey: "offer_parser", state: "ok", startOffsetMin: 3, tokensIn: 18_400, tokensOut: 3_200, tokensCached: 0, durationMs: 24_100 },
    {
      agentKey: "edgar_reader",
      state: "ok",
      startOffsetMin: 16,
      tokensIn: 96_500,
      tokensOut: 5_400,
      tokensCached: 42_000,
      durationMs: 71_800,
      citationIds: ["psg_nw_10q_restructuring", "psg_nw_10q_workforce"],
    },
    {
      agentKey: "warn_scanner",
      state: "no_data",
      startOffsetMin: 16,
      tokensIn: 9_800,
      tokensOut: 420,
      tokensCached: 0,
      durationMs: 6_400,
      noDataReason:
        "No WARN notice filed in MA or NH naming this employer in the 24 months to 2026-08-25. Both registries were reachable and returned zero rows.",
    },
    {
      agentKey: "news_scanner",
      state: "failed",
      attempt: 3,
      startOffsetMin: 17,
      tokensIn: 12_600,
      tokensOut: 0,
      tokensCached: 0,
      durationMs: 91_200,
      error: {
        code: "upstream_timeout",
        message:
          "GDELT DOC 2.0 query exceeded the 30s budget on all three attempts. No partial result was written.",
        permanent: false,
      },
    },
    {
      agentKey: "band_estimator",
      state: "ok",
      startOffsetMin: 19,
      tokensIn: 31_200,
      tokensOut: 2_900,
      tokensCached: 12_000,
      durationMs: 18_700,
      citationIds: ["psg_nw_bls_oews"],
    },
    { agentKey: "equity_modeler", state: "ok", startOffsetMin: 19, tokensIn: 14_100, tokensOut: 4_600, tokensCached: 8_000, durationMs: 15_300 },
    { agentKey: "strategist", state: "ok", startOffsetMin: 24, tokensIn: 42_800, tokensOut: 9_100, tokensCached: 26_000, durationMs: 48_900 },
    { agentKey: "brief_writer", state: "ok", startOffsetMin: 31, tokensIn: 58_300, tokensOut: 14_700, tokensCached: 38_000, durationMs: 96_400 },
    {
      agentKey: "red_team",
      state: "ok",
      startOffsetMin: 38,
      tokensIn: 61_400,
      tokensOut: 6_800,
      tokensCached: 44_000,
      durationMs: 52_100,
      citationIds: ["psg_nw_10q_restructuring", "psg_nw_10q_workforce", "psg_nw_bls_oews"],
    },
  ],
  eng_4M8T: [
    { agentKey: "offer_parser", state: "ok", attempt: 4, startOffsetMin: 4, tokensIn: 412_000, tokensOut: 21_800, tokensCached: 96_000, durationMs: 402_600 },
    { agentKey: "edgar_reader", state: "ok", startOffsetMin: 22, tokensIn: 128_400, tokensOut: 6_100, tokensCached: 61_000, durationMs: 88_200 },
    {
      agentKey: "warn_scanner",
      state: "ok",
      startOffsetMin: 22,
      tokensIn: 11_400,
      tokensOut: 890,
      tokensCached: 0,
      durationMs: 7_900,
      citationIds: ["psg_mf_warn_il"],
    },
    { agentKey: "news_scanner", state: "ok", startOffsetMin: 23, tokensIn: 18_900, tokensOut: 1_400, tokensCached: 0, durationMs: 21_400 },
    { agentKey: "band_estimator", state: "ok", startOffsetMin: 26, tokensIn: 34_600, tokensOut: 3_100, tokensCached: 12_000, durationMs: 19_800 },
    { agentKey: "equity_modeler", state: "ok", startOffsetMin: 26, tokensIn: 46_200, tokensOut: 9_800, tokensCached: 18_000, durationMs: 41_600 },
    { agentKey: "strategist", state: "ok", startOffsetMin: 34, tokensIn: 58_100, tokensOut: 11_200, tokensCached: 31_000, durationMs: 61_300 },
    { agentKey: "brief_writer", state: "ok", startOffsetMin: 44, tokensIn: 71_500, tokensOut: 17_900, tokensCached: 44_000, durationMs: 118_700 },
    { agentKey: "red_team", state: "ok", startOffsetMin: 52, tokensIn: 74_800, tokensOut: 7_400, tokensCached: 52_000, durationMs: 57_400 },
  ],
  eng_9LD4: [
    { agentKey: "offer_parser", state: "ok", startOffsetMin: 3, tokensIn: 21_600, tokensOut: 3_900, tokensCached: 0, durationMs: 27_400 },
    {
      agentKey: "edgar_reader",
      state: "ok",
      startOffsetMin: 14,
      tokensIn: 88_200,
      tokensOut: 4_900,
      tokensCached: 39_000,
      durationMs: 66_100,
      citationIds: ["psg_hr_8k_leadership"],
    },
    {
      agentKey: "warn_scanner",
      state: "no_data",
      startOffsetMin: 14,
      tokensIn: 8_900,
      tokensOut: 380,
      tokensCached: 0,
      durationMs: 5_800,
      noDataReason: "Texas WARN registry returned zero rows for this employer. Terminal, and not a failure.",
    },
    {
      agentKey: "news_scanner",
      state: "ok",
      startOffsetMin: 15,
      tokensIn: 24_100,
      tokensOut: 1_900,
      tokensCached: 0,
      durationMs: 34_800,
      modelServed: "claude-opus-4-8",
      servedNote: FALLBACK_NOTE,
    },
    { agentKey: "band_estimator", state: "ok", startOffsetMin: 18, tokensIn: 29_800, tokensOut: 2_700, tokensCached: 11_000, durationMs: 17_200 },
    { agentKey: "equity_modeler", state: "ok", startOffsetMin: 18, tokensIn: 19_400, tokensOut: 6_100, tokensCached: 9_000, durationMs: 22_900 },
    { agentKey: "strategist", state: "ok", startOffsetMin: 26, tokensIn: 44_900, tokensOut: 9_600, tokensCached: 27_000, durationMs: 51_200 },
    { agentKey: "brief_writer", state: "ok", startOffsetMin: 34, tokensIn: 61_200, tokensOut: 15_400, tokensCached: 40_000, durationMs: 101_300 },
    { agentKey: "red_team", state: "queued", startOffsetMin: 44 },
  ],
  eng_3VB6: [
    { agentKey: "offer_parser", state: "ok", startOffsetMin: 5, tokensIn: 16_900, tokensOut: 2_800, tokensCached: 0, durationMs: 21_600 },
    {
      agentKey: "edgar_reader",
      state: "no_data",
      startOffsetMin: 18,
      tokensIn: 6_400,
      tokensOut: 310,
      tokensCached: 0,
      durationMs: 4_100,
      noDataReason:
        "Calderon Media Group has no CIK. A privately held employer files nothing with the SEC, so this source has nothing to say. The employer half will rest on state records alone, and the brief has to say so.",
    },
    { agentKey: "warn_scanner", state: "running", startOffsetMin: 18, tokensIn: 7_200 },
    { agentKey: "news_scanner", state: "ok", startOffsetMin: 19, tokensIn: 22_300, tokensOut: 1_700, tokensCached: 0, durationMs: 29_100 },
    { agentKey: "band_estimator", state: "queued", startOffsetMin: 26 },
    { agentKey: "equity_modeler", state: "queued", startOffsetMin: 26 },
    { agentKey: "strategist", state: "queued", startOffsetMin: 30 },
    { agentKey: "brief_writer", state: "queued", startOffsetMin: 36 },
    { agentKey: "red_team", state: "queued", startOffsetMin: 44 },
  ],
  eng_6WP1: [
    { agentKey: "offer_parser", state: "ok", startOffsetMin: 3, tokensIn: 19_800, tokensOut: 3_400, tokensCached: 0, durationMs: 25_200 },
    {
      agentKey: "edgar_reader",
      state: "ok",
      startOffsetMin: 15,
      tokensIn: 101_300,
      tokensOut: 5_900,
      tokensCached: 45_000,
      durationMs: 74_600,
      citationIds: ["psg_ab_10k_going_concern"],
    },
    {
      agentKey: "warn_scanner",
      state: "no_data",
      startOffsetMin: 15,
      tokensIn: 9_100,
      tokensOut: 400,
      tokensCached: 0,
      durationMs: 6_100,
      noDataReason: "California WARN registry returned zero rows for this employer.",
    },
    { agentKey: "news_scanner", state: "ok", startOffsetMin: 16, tokensIn: 20_700, tokensOut: 1_600, tokensCached: 0, durationMs: 27_300 },
    { agentKey: "band_estimator", state: "ok", startOffsetMin: 19, tokensIn: 30_400, tokensOut: 2_800, tokensCached: 11_500, durationMs: 18_100 },
    { agentKey: "equity_modeler", state: "ok", startOffsetMin: 19, tokensIn: 17_600, tokensOut: 5_200, tokensCached: 8_500, durationMs: 19_400 },
    { agentKey: "strategist", state: "ok", startOffsetMin: 25, tokensIn: 41_700, tokensOut: 8_900, tokensCached: 25_000, durationMs: 47_600 },
    { agentKey: "brief_writer", state: "ok", startOffsetMin: 33, tokensIn: 56_800, tokensOut: 14_100, tokensCached: 37_000, durationMs: 93_800 },
    { agentKey: "red_team", state: "ok", startOffsetMin: 41, tokensIn: 59_600, tokensOut: 6_400, tokensCached: 42_000, durationMs: 50_200 },
  ],
  eng_8HN5: [
    { agentKey: "offer_parser", state: "ok", startOffsetMin: 2, tokensIn: 15_200, tokensOut: 2_600, tokensCached: 0, durationMs: 19_800 },
    { agentKey: "edgar_reader", state: "queued", startOffsetMin: 12 },
    { agentKey: "warn_scanner", state: "queued", startOffsetMin: 12 },
    { agentKey: "news_scanner", state: "queued", startOffsetMin: 12 },
    { agentKey: "band_estimator", state: "queued", startOffsetMin: 16 },
    { agentKey: "equity_modeler", state: "queued", startOffsetMin: 16 },
    { agentKey: "strategist", state: "queued", startOffsetMin: 22 },
    { agentKey: "brief_writer", state: "queued", startOffsetMin: 30 },
    { agentKey: "red_team", state: "queued", startOffsetMin: 38 },
  ],
  eng_5TZ8: [
    { agentKey: "offer_parser", state: "ok", startOffsetMin: 4, tokensIn: 26_400, tokensOut: 4_300, tokensCached: 0, durationMs: 31_900 },
    {
      agentKey: "edgar_reader",
      state: "no_data",
      startOffsetMin: 17,
      tokensIn: 6_100,
      tokensOut: 290,
      tokensCached: 0,
      durationMs: 3_900,
      noDataReason: "No CIK. Vireo Labs is privately held.",
    },
    { agentKey: "warn_scanner", state: "ok", startOffsetMin: 17, tokensIn: 10_600, tokensOut: 640, tokensCached: 0, durationMs: 7_100 },
    { agentKey: "news_scanner", state: "ok", startOffsetMin: 18, tokensIn: 26_800, tokensOut: 2_100, tokensCached: 0, durationMs: 33_400 },
    { agentKey: "band_estimator", state: "ok", startOffsetMin: 22, tokensIn: 33_100, tokensOut: 3_000, tokensCached: 12_500, durationMs: 19_100 },
    { agentKey: "equity_modeler", state: "ok", startOffsetMin: 22, tokensIn: 38_900, tokensOut: 8_700, tokensCached: 15_000, durationMs: 36_200 },
    { agentKey: "strategist", state: "ok", startOffsetMin: 30, tokensIn: 49_600, tokensOut: 10_400, tokensCached: 29_000, durationMs: 55_800 },
    { agentKey: "brief_writer", state: "ok", startOffsetMin: 39, tokensIn: 64_800, tokensOut: 16_200, tokensCached: 41_000, durationMs: 106_900 },
    { agentKey: "red_team", state: "ok", startOffsetMin: 48, tokensIn: 66_300, tokensOut: 7_000, tokensCached: 46_000, durationMs: 53_600 },
  ],
  eng_0GD2: [
    { agentKey: "offer_parser", state: "ok", attempt: 2, startOffsetMin: 4, tokensIn: 48_300, tokensOut: 5_800, tokensCached: 12_000, durationMs: 63_400 },
    { agentKey: "edgar_reader", state: "ok", startOffsetMin: 19, tokensIn: 94_100, tokensOut: 5_200, tokensCached: 41_000, durationMs: 69_800 },
    { agentKey: "warn_scanner", state: "ok", startOffsetMin: 19, tokensIn: 10_200, tokensOut: 610, tokensCached: 0, durationMs: 6_900 },
    { agentKey: "news_scanner", state: "ok", startOffsetMin: 20, tokensIn: 21_900, tokensOut: 1_700, tokensCached: 0, durationMs: 28_600 },
    { agentKey: "band_estimator", state: "ok", startOffsetMin: 24, tokensIn: 32_400, tokensOut: 2_900, tokensCached: 12_000, durationMs: 18_600 },
    { agentKey: "equity_modeler", state: "ok", startOffsetMin: 24, tokensIn: 18_800, tokensOut: 5_600, tokensCached: 9_000, durationMs: 20_800 },
    { agentKey: "strategist", state: "ok", attempt: 2, startOffsetMin: 33, tokensIn: 88_200, tokensOut: 18_400, tokensCached: 52_000, durationMs: 104_700 },
    { agentKey: "brief_writer", state: "ok", attempt: 3, startOffsetMin: 46, tokensIn: 152_600, tokensOut: 38_900, tokensCached: 96_000, durationMs: 261_400 },
    { agentKey: "red_team", state: "ok", attempt: 2, startOffsetMin: 61, tokensIn: 128_400, tokensOut: 13_100, tokensCached: 88_000, durationMs: 112_800 },
  ],
};

function iso(baseIso: string, offsetMin: number): string {
  return new Date(Date.parse(baseIso) + offsetMin * 60_000).toISOString();
}

/**
 * `input_hash` is a real SHA-256 in production. It is not computed here because
 * this module has to stay importable from anywhere; the console hashes the
 * canonical string below on the server. See `derive.ts`.
 */
export function runInputCanonical(r: AgentRun): string {
  return [
    r.engagementId,
    r.agentKey,
    r.contractVersion,
    r.promptVersion,
    r.policyVersion,
    r.modelRequested,
    String(r.attempt),
  ].join(" ");
}

export function runsForEngagement(engagementId: string, startedAt: string): readonly AgentRun[] {
  const specs = SPECS[engagementId] ?? [];
  return specs.map((s) => {
    const meta = AGENT_META[s.agentKey];
    const startedIso = iso(startedAt, s.startOffsetMin);
    const terminal = s.state === "ok" || s.state === "no_data" || s.state === "failed";
    const durationMs = s.durationMs ?? 0;
    return {
      id: `run_${engagementId}_${s.agentKey}`,
      engagementId,
      agentKey: s.agentKey,
      state: s.state,
      attempt: s.attempt ?? 1,
      maxAttempts: 3,
      modelRequested: meta.model,
      modelServed: s.modelServed ?? meta.model,
      servedNote: s.servedNote ?? null,
      contractVersion: CONTRACT_VERSION,
      promptVersion: PROMPT_VERSION,
      policyVersion: POLICY_VERSION,
      tokensIn: s.tokensIn ?? 0,
      tokensOut: s.tokensOut ?? 0,
      tokensCached: s.tokensCached ?? 0,
      durationMs,
      startedAt: startedIso,
      finishedAt: terminal ? new Date(Date.parse(startedIso) + durationMs).toISOString() : null,
      noDataReason: s.noDataReason ?? null,
      error: s.error ?? null,
      citations: (s.citationIds ?? []).map((id) => PASSAGES[id]).filter((c): c is RunCitation => Boolean(c)),
    } satisfies AgentRun;
  });
}
