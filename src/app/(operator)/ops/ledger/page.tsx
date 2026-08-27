import type { Metadata } from "next";
import Link from "next/link";
import { MoneyDelta, MoneyWalk, type Direction } from "@/components/operator/MoneyDelta";
import { VerificationBadge, verificationRail } from "@/components/operator/VerificationBadge";
import { FixtureNote, PageHeading, Panel, ScrollX } from "@/components/operator/primitives";
import {
  BENCHMARK_EXCLUSION_NOTE,
  BENCHMARK_MIN_N,
  LEDGER_ROWS,
  ledgerAggregate,
} from "@/demo/operator/ledger";
import type { LedgerAxis, LedgerRow } from "@/demo/operator/types";
import { formatUSD, fromMicros } from "@/domain/money/money";
import { formatDay } from "../../_lib/console";
import { StatTile } from "../../_lib/ui";

/**
 * THE OUTCOME LEDGER.
 *
 * Original → counter → employer response → what was finally written down, per
 * axis, per engagement. The column that decides what the whole table is worth is
 * VERIFICATION: an aggregate built over self-reported rows is a marketing
 * number, and one built over operator-verified rows is the only durable asset
 * this business accumulates. The three levels never get summed together without
 * saying which is which.
 *
 * Money is a bigint. Every figure below is formatted here, on the server, and
 * crosses into the presentational components as a finished string.
 */
export const metadata: Metadata = {
  title: "Outcome ledger",
  description:
    "What each negotiation asked for, what the employer answered, what was finally written down, and how well each row is evidenced.",
};

/** The movement an axis actually achieved: what was written down, against what was offered. */
function axisOutcome(a: LedgerAxis): {
  readonly deltaText: string;
  readonly direction: Direction;
  readonly basis: string;
} {
  const landed = a.finalWritten ?? a.employerResponse;
  if (!landed) {
    return {
      deltaText: "no outcome in writing",
      direction: "unknown",
      basis: "The employer has not answered on this axis, so there is no movement to record.",
    };
  }
  const deltaMicros = landed.micros - a.original.micros;
  const text = formatUSD(fromMicros(deltaMicros < 0n ? -deltaMicros : deltaMicros));
  const direction: Direction = deltaMicros > 0n ? "up" : deltaMicros < 0n ? "down" : "flat";
  return {
    deltaText: deltaMicros === 0n ? formatUSD(fromMicros(0n)) : `${deltaMicros > 0n ? "+" : "−"}${text}`,
    direction,
    basis: a.finalWritten
      ? "Against the original, as finally written down."
      : "Against the original, on the employer’s response — nothing is written down yet.",
  };
}

function recurringDeltaMicros(r: LedgerRow): bigint | null {
  const a = r.axes.find((x) => x.axis === "A_recurring_cash");
  if (!a) return null;
  const landed = a.finalWritten ?? a.employerResponse;
  return landed ? landed.micros - a.original.micros : null;
}

function median(values: readonly bigint[]): bigint | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2n;
}

export default function LedgerPage() {
  const rows = LEDGER_ROWS;
  const agg = ledgerAggregate(rows);

  const eligible = rows.filter((r) => r.tenantId === "live" && r.verification !== "self_reported");
  const eligibleDeltas = eligible
    .map(recurringDeltaMicros)
    .filter((m): m is bigint => m !== null);
  const wouldPublishMicros = median(eligibleDeltas);
  const wouldPublishText = wouldPublishMicros === null ? "no eligible rows" : formatUSD(fromMicros(wouldPublishMicros));

  return (
    <div className="space-y-8">
      <PageHeading
        eyebrow="Outcome ledger"
        title="What was actually written down"
        lede={
          <>
            Original, counter, employer response, final — per axis, per engagement. The number that matters is
            not the ask, it is what ended up in the signed letter, and the only thing that makes that number
            worth anything is how well it is evidenced.
          </>
        }
      />

      <FixtureNote>
        No database is wired in this deployment. Every row below is an authored fixture, and the demo row is
        marked as one.
      </FixtureNote>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Operator-verified"
          value={String(agg.nVerified)}
          tone="good"
          note="An operator compared the executed document against the original, line by line, and both documents are retained."
        />
        <StatTile
          label="Document-supported"
          value={String(agg.nDocumentSupported)}
          tone="low"
          note="A document carries the numbers, but it is not the executed letter and no operator has seen the executed letter."
        />
        <StatTile
          label="Self-reported"
          value={String(agg.nSelfReported)}
          tone="medium"
          note="Told to us on a call. Nothing in writing, nothing held, nothing verified. It counts toward nothing."
        />
        <StatTile
          label="Excluded demo rows"
          value={String(agg.nExcludedDemo)}
          note="Invented end to end and structurally incapable of reaching the benchmark. Not filtered out — unreferenceable."
        />
      </div>

      <Panel
        title="Benchmark"
        subtitle="What the published benchmark would say if it were allowed to publish, and the two reasons it is not."
      >
        <div className="grid gap-6 px-5 py-5 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
          <div className="rounded-lg border border-dashed border-rule bg-paper-sunken px-4 py-4">
            <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">
              Median recurring-cash gain
            </p>
            <p className="tnum mt-1.5 font-display text-3xl leading-none tracking-tight text-ink-faint">
              {wouldPublishText}
            </p>
            <p className="tnum mt-2 text-[11px] leading-relaxed text-ink-faint">
              over n = {agg.n} eligible {agg.n === 1 ? "row" : "rows"}
            </p>
            <p className="mt-3 inline-block rounded-sm border border-critical/45 bg-critical/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-critical">
              {agg.suppressed ? "Suppressed · not published" : "Publishable"}
            </p>
          </div>

          <div className="space-y-3.5 text-[13px] leading-relaxed text-ink-soft">
            <p>
              <span className="font-medium text-ink">Suppressed below n = {BENCHMARK_MIN_N}.</span> The
              benchmark refuses to publish a cell with fewer than {BENCHMARK_MIN_N} eligible outcomes, and
              only operator-verified and document-supported rows are eligible. There are {agg.n} of them, so
              the figure on the left exists as arithmetic and is published nowhere. It is shown here, on an
              internal surface, so an operator can see how far the ledger is from being able to say anything
              in public.
            </p>
            <p>
              <span className="font-medium text-ink">Demo rows cannot contribute.</span>{" "}
              {BENCHMARK_EXCLUSION_NOTE}
            </p>
            <p className="text-[12px] text-ink-faint">
              As implemented in <code className="font-mono">drizzle/0000_init.sql</code>, the column carrying
              that distinction is <code className="font-mono">data_class</code> and the two constraints are
              named <code className="font-mono">benchmark_contributions_customer_only</code> — CHECK
              (data_class = ‘customer’) — and{" "}
              <code className="font-mono">benchmark_contributions_engagement_data_class_fkey</code>, a
              composite foreign key on (engagement_id, data_class) into engagements(id, data_class). This
              console says “tenant” for brevity. Getting a demo outcome into the benchmark would require a
              row that the CHECK rejects and a parent the foreign key cannot find, so no forgotten WHERE
              clause can leak one in.
            </p>
          </div>
        </div>
      </Panel>

      <Panel
        title={`Ledger (${rows.length})`}
        subtitle="A left rail carries the verification level so the strength of a row is visible before a word of it is read."
      >
        <ul className="divide-y divide-rule">
          {rows.map((r) => {
            const recurring = recurringDeltaMicros(r);
            return (
              <li key={`${r.tenantId}:${r.engagementId}`} className="relative">
                <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-[3px] ${verificationRail(r.verification)}`} />
                <article className="px-5 py-5 pl-6">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
                    <h3 className="text-[15px] font-semibold tracking-tight text-ink">{r.employerName}</h3>
                    <span className="text-[13px] text-ink-soft">{r.roleTitle}</span>
                    <code className="font-mono text-[11px] text-ink-faint">{r.engagementId}</code>
                    {r.tenantId === "demo" ? (
                      <span className="rounded-sm border border-sim/40 bg-sim-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-sim">
                        Demo tenant · cannot contribute
                      </span>
                    ) : null}
                    <span className="tnum ml-auto text-[11px] text-ink-faint">closed {formatDay(r.closedAt)}</span>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <VerificationBadge level={r.verification} showRank />
                    <span className="text-[11px] uppercase tracking-[0.1em] text-ink-faint">
                      outcome: {r.outcome}
                    </span>
                    {recurring !== null ? (
                      <span className="inline-flex items-baseline gap-1.5">
                        <span className="text-[11px] uppercase tracking-[0.1em] text-ink-faint">
                          recurring cash
                        </span>
                        <MoneyDelta
                          size="lg"
                          deltaText={`${recurring > 0n ? "+" : recurring < 0n ? "−" : ""}${formatUSD(
                            fromMicros(recurring < 0n ? -recurring : recurring),
                          )}`}
                          direction={recurring > 0n ? "up" : recurring < 0n ? "down" : "flat"}
                        />
                      </span>
                    ) : null}
                  </div>

                  <p className="mt-2.5 max-w-3xl text-[12px] leading-relaxed text-ink-faint">{r.evidenceNote}</p>

                  <ScrollX label={`Axis walk for ${r.engagementId}`}>
                    <table className="mt-4 w-full min-w-[46rem] border-collapse text-left">
                      <caption className="sr-only">
                        Original, counter sent, employer response and final written amount for each axis.
                      </caption>
                      <thead>
                        <tr className="border-b border-rule text-[10px] uppercase tracking-[0.12em] text-ink-faint">
                          <th scope="col" className="py-2 pr-5 font-medium">Axis</th>
                          <th scope="col" className="py-2 pr-5 font-medium">Original → counter → response → final</th>
                          <th scope="col" className="py-2 text-right font-medium">Delta</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-rule">
                        {r.axes.map((a) => {
                          const o = axisOutcome(a);
                          return (
                            <tr key={a.axis} className="align-top">
                              <th scope="row" className="py-3 pr-5 text-[13px] font-medium text-ink">
                                {a.label}
                              </th>
                              <td className="py-3 pr-5">
                                <MoneyWalk
                                  steps={[
                                    { label: "original", text: formatUSD(a.original) },
                                    { label: "counter", text: formatUSD(a.counterSent) },
                                    {
                                      label: "response",
                                      text: a.employerResponse ? formatUSD(a.employerResponse) : null,
                                    },
                                    { label: "final", text: a.finalWritten ? formatUSD(a.finalWritten) : null },
                                  ]}
                                />
                              </td>
                              <td className="py-3 text-right">
                                <MoneyDelta deltaText={o.deltaText} direction={o.direction} />
                                <p className="mt-1 max-w-[16rem] text-[10px] leading-relaxed text-ink-faint">
                                  {o.basis}
                                </p>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </ScrollX>
                </article>
              </li>
            );
          })}
        </ul>
      </Panel>

      <p className="max-w-3xl text-[12px] leading-relaxed text-ink-faint">
        Equity figures are the employer’s own quote at the basis the employer stated. Offerproof does not
        independently value a private grant, and nothing on this page is a valuation.{" "}
        <Link
          href="/ops/cost"
          className="text-accent underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          What each of these outcomes cost to produce
        </Link>
        .
      </p>
    </div>
  );
}
