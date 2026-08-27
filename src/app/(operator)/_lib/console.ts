import type { NavTarget } from "@/components/operator/OperatorShell";
import { ENGAGEMENTS, engagementById } from "@/demo/operator/engagements";
import type { Engagement } from "@/demo/operator/types";

/**
 * Console-wide constants and the two or three formatters the five operator
 * routes share. Kept in one private module so the surfaces cannot drift.
 *
 * This file is imported only by server components under `src/app/(operator)`.
 * It touches no bigint that leaves the server and no `node:` builtin.
 */

/**
 * The signed-in coach. Every approval on this console binds to a named person;
 * with auth wired this would come from the session rather than from here.
 */
export const OPERATOR_NAME = "D. Ferreira";

/**
 * The engagement every unknown id falls back to.
 *
 * A console with no database must never dead-end on a 404. `eng_7QK2` is the
 * fullest specimen: it has a failed run, a legitimate `no_data` run, a brief
 * dossier, a prior approval that its own later edit voided, and the citation
 * whose quoted span no longer matches its source.
 */
export const DEMO_ENGAGEMENT_ID = "eng_7QK2";

export const OPS_NAV: readonly NavTarget[] = [
  { href: "/ops", label: "Queue", match: "/ops", exact: true },
  { href: `/ops/runs/${DEMO_ENGAGEMENT_ID}`, label: "Runs", match: "/ops/runs" },
  { href: `/ops/brief/${DEMO_ENGAGEMENT_ID}`, label: "Brief", match: "/ops/brief" },
  { href: "/ops/ledger", label: "Ledger", match: "/ops/ledger" },
  { href: "/ops/cost", label: "Unit economics", match: "/ops/cost" },
];

export interface ResolvedEngagement {
  readonly engagement: Engagement;
  /** True when the requested id matched nothing and the demo one was substituted. */
  readonly fellBack: boolean;
  readonly requestedId: string;
}

export function resolveEngagement(id: string): ResolvedEngagement {
  const exact = engagementById(id);
  if (exact) return { engagement: exact, fellBack: false, requestedId: id };
  const fallback = engagementById(DEMO_ENGAGEMENT_ID) ?? ENGAGEMENTS[0];
  return { engagement: fallback, fellBack: true, requestedId: id };
}

/**
 * Deterministic, UTC, and identical on the server and in the browser.
 *
 * `toLocaleString` would render one string during the server pass and a
 * different one after hydration on any machine outside UTC, which is a real
 * React error rather than a cosmetic one.
 */
export function formatInstant(iso: string): string {
  const s = new Date(iso).toISOString();
  return `${s.slice(0, 10)} ${s.slice(11, 16)} UTC`;
}

export function formatDay(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}
