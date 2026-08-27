import { money } from "@/domain/money/money";
import type { LedgerAxis, LedgerRow } from "./types";

/**
 * The outcome ledger.
 *
 * The whole point of this table is the VERIFICATION column. An aggregate built
 * over self-reported rows is a marketing number; one built over operator-verified
 * rows is the only durable asset this business accumulates. The three levels are
 * therefore given three visually distinct treatments and are never summed
 * together without saying which is which.
 */

function axis(
  a: LedgerAxis["axis"],
  label: string,
  original: number,
  counter: number,
  response: number | null,
  final: number | null,
): LedgerAxis {
  return {
    axis: a,
    label,
    original: money(original),
    counterSent: money(counter),
    employerResponse: response === null ? null : money(response),
    finalWritten: final === null ? null : money(final),
  };
}

export const LEDGER_ROWS: readonly LedgerRow[] = [
  {
    engagementId: "eng_0GD2",
    tenantId: "live",
    employerName: "Brightline Logistics",
    roleTitle: "Senior Product Manager",
    closedAt: "2026-08-26T16:20:00.000Z",
    verification: "operator_verified",
    evidenceNote:
      "Countersigned offer letter on file, compared line by line against the original by R. Okonjo on 2026-08-26. Both documents retained.",
    outcome: "improved",
    axes: [
      axis("A_recurring_cash", "Recurring cash", 186_000, 214_000, 198_000, 198_000),
      axis("B_one_time_cash", "One-time cash", 15_000, 40_000, 25_000, 25_000),
      axis("C_equity", "Equity (employer quote)", 120_000, 160_000, 120_000, 120_000),
    ],
  },
  {
    engagementId: "eng_2PN7",
    tenantId: "live",
    employerName: "Kestrel Analytics",
    roleTitle: "Staff Security Engineer",
    closedAt: "2026-08-19T13:05:00.000Z",
    verification: "document_supported",
    evidenceNote:
      "Revised offer email from the employer forwarded by the candidate. It carries the numbers but is not the executed letter, and no operator has seen the executed letter.",
    outcome: "improved",
    axes: [
      axis("A_recurring_cash", "Recurring cash", 205_000, 236_000, 221_500, 221_500),
      axis("B_one_time_cash", "One-time cash", 25_000, 45_000, 35_000, 35_000),
      axis("C_equity", "Equity (employer quote)", 180_000, 220_000, 180_000, 180_000),
    ],
  },
  {
    engagementId: "eng_5TZ8",
    tenantId: "live",
    employerName: "Vireo Labs",
    roleTitle: "Head of Data Platform",
    closedAt: "2026-08-27T10:15:00.000Z",
    verification: "self_reported",
    evidenceNote:
      "The candidate told us these figures on a call. Nothing is in writing, we hold no document, and no operator has verified any of it. It counts toward nothing.",
    outcome: "improved",
    axes: [
      axis("A_recurring_cash", "Recurring cash", 232_000, 268_000, 249_000, null),
      axis("B_one_time_cash", "One-time cash", 30_000, 60_000, 40_000, null),
      axis("C_equity", "Equity (employer quote)", 240_000, 300_000, null, null),
    ],
  },
  {
    engagementId: "demo_0001",
    tenantId: "demo",
    employerName: "Northwind Health Systems",
    roleTitle: "Staff Data Engineer",
    closedAt: "2026-08-27T00:00:00.000Z",
    verification: "self_reported",
    evidenceNote:
      "The worked example. Invented end to end, and structurally incapable of reaching the benchmark.",
    outcome: "held",
    axes: [
      axis("A_recurring_cash", "Recurring cash", 186_000, 224_000, null, null),
      axis("B_one_time_cash", "One-time cash", 20_000, 35_000, null, null),
      axis("C_equity", "Equity (employer quote)", 118_000, 150_000, null, null),
    ],
  },
];

/** The benchmark will not publish under this. */
export const BENCHMARK_MIN_N = 5;

export const BENCHMARK_EXCLUSION_NOTE =
  "Demo rows cannot contribute, and not because a query filters them out. The outcome row is keyed on (tenant_id, engagement_id); demo engagements live under tenant_id = 'demo'. The benchmark table's foreign key references (tenant_id, engagement_id) with tenant_id pinned to the live tenant, so a demo row cannot be referenced at all. A forgotten WHERE clause cannot leak one in.";

export interface LedgerAggregate {
  readonly n: number;
  readonly nVerified: number;
  readonly nDocumentSupported: number;
  readonly nSelfReported: number;
  readonly nExcludedDemo: number;
  readonly suppressed: boolean;
  readonly medianRecurringDeltaText: string;
}

export function ledgerAggregate(rows: readonly LedgerRow[] = LEDGER_ROWS): LedgerAggregate {
  const live = rows.filter((r) => r.tenantId === "live");
  const eligible = live.filter((r) => r.verification !== "self_reported");
  return {
    n: eligible.length,
    nVerified: live.filter((r) => r.verification === "operator_verified").length,
    nDocumentSupported: live.filter((r) => r.verification === "document_supported").length,
    nSelfReported: live.filter((r) => r.verification === "self_reported").length,
    nExcludedDemo: rows.filter((r) => r.tenantId === "demo").length,
    suppressed: eligible.length < BENCHMARK_MIN_N,
    medianRecurringDeltaText: "withheld",
  };
}
