import { LIST_PRICE_MICROS } from "./rates";
import type { Engagement, EngagementState } from "./types";
import { SLA_LIVE_STATES } from "./types";

/**
 * THE CONSOLE CLOCK IS FIXED.
 *
 * Every SLA figure on this console is measured against this instant rather than
 * `Date.now()`. Two reasons, and both matter: a server-rendered countdown built
 * on the real clock hydrates to a different string than it rendered, and a demo
 * whose colours change depending on when you open it cannot be reasoned about.
 * The queue says this on the page — it does not pretend to be live.
 */
export const CONSOLE_NOW = "2026-08-27T14:00:00.000Z";
export const CONSOLE_NOW_MS = Date.parse(CONSOLE_NOW);

export const SLA_HOURS = 48;

/**
 * Nine states, eight engagements, every lifecycle state represented at least
 * once and every SLA band represented at least once — breached, under six hours,
 * under eighteen, and comfortable.
 */
export const ENGAGEMENTS: readonly Engagement[] = [
  {
    id: "eng_4M8T",
    candidateRef: "Candidate 4M8T",
    employerName: "Meridian Freight Systems",
    roleTitle: "Director of Engineering",
    level: "M2",
    locationLabel: "Chicago, IL",
    state: "coach_review",
    operator: "R. Okonjo",
    startedAt: "2026-08-25T13:10:00.000Z",
    dueAt: "2026-08-27T13:10:00.000Z",
    deliveredAt: null,
    priceMicros: LIST_PRICE_MICROS,
    coachMinutes: 132,
    retrievalFetches: 41,
    ocrPages: 26,
    note: "Past the promise. Offer letter ran 26 pages with a separate equity plan; the parser needed four attempts.",
  },
  {
    id: "eng_7QK2",
    candidateRef: "Candidate 7QK2",
    employerName: "Northwind Health Systems",
    roleTitle: "Staff Data Engineer",
    level: "L5",
    locationLabel: "Boston, MA",
    state: "coach_review",
    operator: "D. Ferreira",
    startedAt: "2026-08-25T17:25:00.000Z",
    dueAt: "2026-08-27T17:25:00.000Z",
    deliveredAt: null,
    priceMicros: LIST_PRICE_MICROS,
    coachMinutes: 74,
    retrievalFetches: 23,
    ocrPages: 6,
    note: "Draft is written and red-teamed. One citation no longer matches its source — blocked until it is re-anchored.",
  },
  {
    id: "eng_9LD4",
    candidateRef: "Candidate 9LD4",
    employerName: "Halcyon Robotics",
    roleTitle: "Senior ML Engineer",
    level: "L4",
    locationLabel: "Austin, TX",
    state: "drafted",
    operator: "S. Amari",
    startedAt: "2026-08-25T19:40:00.000Z",
    dueAt: "2026-08-27T19:40:00.000Z",
    deliveredAt: null,
    priceMicros: LIST_PRICE_MICROS,
    coachMinutes: 58,
    retrievalFetches: 19,
    ocrPages: 4,
    note: "Draft complete, not yet red-teamed. One research step was served by a fallback model.",
  },
  {
    id: "eng_3VB6",
    candidateRef: "Candidate 3VB6",
    employerName: "Calderon Media Group",
    roleTitle: "VP Product Marketing",
    level: null,
    locationLabel: "New York, NY",
    state: "researching",
    operator: "M. Lindqvist",
    startedAt: "2026-08-26T01:15:00.000Z",
    dueAt: "2026-08-28T01:15:00.000Z",
    deliveredAt: null,
    priceMicros: LIST_PRICE_MICROS,
    coachMinutes: 22,
    retrievalFetches: 14,
    ocrPages: 3,
    note: "Private company. No EDGAR filings; the employer half will rest on WARN and state records only.",
  },
  {
    id: "eng_6WP1",
    candidateRef: "Candidate 6WP1",
    employerName: "Ardent Bioscience",
    roleTitle: "Principal Scientist",
    level: "P5",
    locationLabel: "San Diego, CA",
    state: "delivered",
    operator: "D. Ferreira",
    startedAt: "2026-08-25T22:00:00.000Z",
    dueAt: "2026-08-27T22:00:00.000Z",
    deliveredAt: "2026-08-27T09:30:00.000Z",
    priceMicros: LIST_PRICE_MICROS,
    coachMinutes: 96,
    retrievalFetches: 27,
    ocrPages: 5,
    note: "Delivered with 12h 30m to spare.",
  },
  {
    id: "eng_8HN5",
    candidateRef: "Candidate 8HN5",
    employerName: "Pallas Financial",
    roleTitle: "Quantitative Developer",
    level: "AVP",
    locationLabel: "Jersey City, NJ",
    state: "intake",
    operator: null,
    startedAt: "2026-08-26T21:50:00.000Z",
    dueAt: "2026-08-28T21:50:00.000Z",
    deliveredAt: null,
    priceMicros: LIST_PRICE_MICROS,
    coachMinutes: 6,
    retrievalFetches: 2,
    ocrPages: 0,
    note: "Unassigned. Intake fields are parsed but nobody has confirmed them with the candidate yet.",
  },
  {
    id: "eng_5TZ8",
    candidateRef: "Candidate 5TZ8",
    employerName: "Vireo Labs",
    roleTitle: "Head of Data Platform",
    level: null,
    locationLabel: "Remote (US)",
    state: "negotiating",
    operator: "S. Amari",
    startedAt: "2026-08-24T08:00:00.000Z",
    dueAt: "2026-08-26T08:00:00.000Z",
    deliveredAt: "2026-08-26T05:15:00.000Z",
    priceMicros: LIST_PRICE_MICROS,
    coachMinutes: 168,
    retrievalFetches: 31,
    ocrPages: 9,
    note: "Counter sent. Third coaching call booked; coach minutes are the reason this one is thin.",
  },
  {
    id: "eng_0GD2",
    candidateRef: "Candidate 0GD2",
    employerName: "Brightline Logistics",
    roleTitle: "Senior Product Manager",
    level: "L5",
    locationLabel: "Denver, CO",
    state: "closed",
    operator: "R. Okonjo",
    startedAt: "2026-08-22T10:00:00.000Z",
    dueAt: "2026-08-24T10:00:00.000Z",
    deliveredAt: "2026-08-24T11:40:00.000Z",
    priceMicros: LIST_PRICE_MICROS,
    coachMinutes: 214,
    retrievalFetches: 38,
    ocrPages: 11,
    note: "Delivered 1h 40m late and re-reviewed twice. Underwater on fully-loaded cost.",
  },
];

export function engagementById(id: string): Engagement | undefined {
  return ENGAGEMENTS.find((e) => e.id === id);
}

/* ------------------------------------------------------------------ */
/* SLA                                                                 */
/* ------------------------------------------------------------------ */

export type SlaBand = "breached" | "critical" | "warning" | "comfortable" | "stopped";

export interface Sla {
  readonly band: SlaBand;
  /** Signed. Negative means the promise is already broken. */
  readonly minutesRemaining: number;
  readonly label: string;
  /** Fraction of the 48-hour window consumed, clamped to 0..1 for the meter. */
  readonly elapsedFraction: number;
  readonly stoppedNote: string | null;
}

function formatSpan(minutes: number): string {
  const m = Math.abs(minutes);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem}m`;
  return `${h}h ${String(rem).padStart(2, "0")}m`;
}

export function slaFor(e: Engagement, nowMs: number = CONSOLE_NOW_MS): Sla {
  const dueMs = Date.parse(e.dueAt);
  const startMs = Date.parse(e.startedAt);
  const windowMs = dueMs - startMs;

  if (!SLA_LIVE_STATES.includes(e.state)) {
    const deliveredMs = e.deliveredAt ? Date.parse(e.deliveredAt) : nowMs;
    const took = deliveredMs - startMs;
    const late = deliveredMs > dueMs;
    return {
      band: "stopped",
      minutesRemaining: Math.round((dueMs - deliveredMs) / 60_000),
      label: `Delivered in ${formatSpan(Math.round(took / 60_000))}`,
      elapsedFraction: Math.min(1, took / windowMs),
      stoppedNote: late
        ? `${formatSpan(Math.round((deliveredMs - dueMs) / 60_000))} over the promise`
        : `${formatSpan(Math.round((dueMs - deliveredMs) / 60_000))} to spare`,
    };
  }

  const minutesRemaining = Math.round((dueMs - nowMs) / 60_000);
  const band: SlaBand =
    minutesRemaining < 0 ? "breached" : minutesRemaining < 360 ? "critical" : minutesRemaining < 1080 ? "warning" : "comfortable";

  return {
    band,
    minutesRemaining,
    label: minutesRemaining < 0 ? `${formatSpan(minutesRemaining)} over` : `${formatSpan(minutesRemaining)} left`,
    elapsedFraction: Math.max(0, Math.min(1, (nowMs - startMs) / windowMs)),
    stoppedNote: null,
  };
}

export const STATE_LABEL: Readonly<Record<EngagementState, string>> = {
  intake: "Intake",
  researching: "Researching",
  drafted: "Drafted",
  coach_review: "Coach review",
  delivered: "Delivered",
  negotiating: "Negotiating",
  closed: "Closed",
};
