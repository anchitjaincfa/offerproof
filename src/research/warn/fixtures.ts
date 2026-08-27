import type { UsState, WarnNotice } from "./types";

/**
 * SYNTHETIC fixture data — authored by us, NOT scraped public records.
 *
 * Every snapshot built from these rows is `retrievalMode: "synthetic"`, which
 * `classifyProvenance` maps to `simulated`, which the red team refuses to let
 * back a material claim unless the operator explicitly opts in. That is the
 * point: the dataset is here so the state adapter layer, the detectors and the
 * demo are exercisable offline, and the pipeline is structurally prevented from
 * passing it off as a public record.
 *
 * Replacing a state's adapter with a real one is a drop-in: implement
 * `WarnAdapter.search` and the provenance upgrades to `public_real` on its own.
 */
export interface WarnFixtureSet {
  readonly state: UsState;
  readonly publisher: string;
  readonly canonicalUri: string;
  readonly notices: readonly WarnNotice[];
}

const CA_URI = "https://edd.ca.gov/en/jobs_and_training/Layoff_Services_WARN";
const NY_URI = "https://dol.ny.gov/warn-notices";
const WA_URI = "https://esd.wa.gov/about-employees/WARN";
const TX_URI = "https://www.twc.texas.gov/programs/warn-act-notices";
const MA_URI = "https://www.mass.gov/lists/worker-adjustment-and-retraining-notification-warn-notices";

const URI_BY_STATE: Readonly<Record<UsState, string>> = {
  CA: CA_URI,
  NY: NY_URI,
  WA: WA_URI,
  TX: TX_URI,
  MA: MA_URI,
  IL: "https://dceo.illinois.gov/workforcedevelopment/warn.html",
  NJ: "https://www.nj.gov/labor/employer-services/warn/",
  CO: "https://cdle.colorado.gov/employers/layoff-separations/layoff-warn-list",
  OR: "https://www.oregon.gov/highered/institutions-programs/workforce/Pages/warn.aspx",
  GA: "https://www.dol.state.ga.us/public/es/warn/searchwarns/list",
};

function notice(n: Omit<WarnNotice, "recordText" | "sourceUrl"> & { recordText?: string }): WarnNotice {
  const recordText =
    n.recordText ??
    `${n.noticeDate} | ${n.employerName} | ${n.city ?? "—"}, ${n.state} | ` +
      `${n.closureType === "closure" ? "Facility Closure" : "Layoff"} | ` +
      `${n.employeesAffected ?? "—"} employees affected | effective ${n.effectiveDate ?? "—"}`;
  return { ...n, recordText, sourceUrl: URI_BY_STATE[n.state] };
}

export const WARN_FIXTURES: readonly WarnFixtureSet[] = [
  {
    state: "CA",
    publisher: "California Employment Development Department (fixture)",
    canonicalUri: CA_URI,
    notices: [
      notice({
        id: "CA-2026-00412",
        state: "CA",
        employerName: "Northbay Analytics, Inc.",
        cik: null,
        noticeDate: "2026-06-12",
        effectiveDate: "2026-08-14",
        employeesAffected: 214,
        city: "San Jose",
        county: "Santa Clara",
        closureType: "layoff",
      }),
      notice({
        id: "CA-2026-00518",
        state: "CA",
        employerName: "Northbay Analytics, Inc.",
        cik: null,
        noticeDate: "2026-07-30",
        effectiveDate: "2026-09-29",
        employeesAffected: 96,
        city: "Sunnyvale",
        county: "Santa Clara",
        closureType: "layoff",
      }),
      notice({
        id: "CA-2026-00233",
        state: "CA",
        employerName: "Pacific Harbor Robotics Corp.",
        cik: null,
        noticeDate: "2026-03-04",
        effectiveDate: "2026-05-05",
        employeesAffected: 41,
        city: "Fremont",
        county: "Alameda",
        closureType: "closure",
      }),
    ],
  },
  {
    state: "NY",
    publisher: "New York State Department of Labor (fixture)",
    canonicalUri: NY_URI,
    notices: [
      notice({
        id: "NY-2026-1104",
        state: "NY",
        employerName: "Northbay Analytics, Inc.",
        cik: null,
        noticeDate: "2026-06-15",
        effectiveDate: "2026-08-17",
        employeesAffected: 58,
        city: "New York",
        county: "New York",
        closureType: "layoff",
      }),
      notice({
        id: "NY-2026-0902",
        state: "NY",
        employerName: "Hudson Line Freight LLC",
        cik: null,
        noticeDate: "2026-02-20",
        effectiveDate: "2026-04-22",
        employeesAffected: 133,
        city: "Yonkers",
        county: "Westchester",
        closureType: "closure",
      }),
    ],
  },
  {
    state: "WA",
    publisher: "Washington State Employment Security Department (fixture)",
    canonicalUri: WA_URI,
    notices: [
      notice({
        id: "WA-2026-0077",
        state: "WA",
        employerName: "Cascade Grid Systems, Inc.",
        cik: null,
        noticeDate: "2026-05-01",
        effectiveDate: "2026-07-01",
        employeesAffected: 187,
        city: "Bellevue",
        county: "King",
        closureType: "layoff",
      }),
    ],
  },
  {
    state: "TX",
    publisher: "Texas Workforce Commission (fixture)",
    canonicalUri: TX_URI,
    notices: [
      notice({
        id: "TX-2026-0311",
        state: "TX",
        employerName: "Lone Star Semiconductor Holdings",
        cik: null,
        noticeDate: "2026-04-18",
        effectiveDate: "2026-06-19",
        employeesAffected: 305,
        city: "Austin",
        county: "Travis",
        closureType: "layoff",
      }),
    ],
  },
  {
    state: "MA",
    publisher: "Massachusetts Executive Office of Labor and Workforce Development (fixture)",
    canonicalUri: MA_URI,
    notices: [
      notice({
        id: "MA-2026-0042",
        state: "MA",
        employerName: "Charles River Diagnostics Corp.",
        cik: null,
        noticeDate: "2026-01-29",
        effectiveDate: "2026-03-30",
        employeesAffected: 64,
        city: "Cambridge",
        county: "Middlesex",
        closureType: "layoff",
      }),
    ],
  },
];
