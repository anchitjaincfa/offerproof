import type { Metadata } from "next";
import Link from "next/link";
import { CostBar, UnderwaterFlag, type CostSegment } from "@/components/operator/CostBar";
import { StateChip } from "@/components/operator/StateChip";
import { FixtureNote, PageHeading, Panel, ScrollX } from "@/components/operator/primitives";
import { costRows, costTotals } from "@/demo/operator/derive";
import {
  COACH_MICROS_PER_MINUTE,
  LIST_PRICE_MICROS,
  OCR_MICROS_PER_PAGE,
  RETRIEVAL_MICROS_PER_FETCH,
  formatBps,
  formatMicros,
  formatTokens,
} from "@/demo/operator/rates";
import { StatTile } from "../../_lib/ui";

/**
 * UNIT ECONOMICS.
 *
 * One flat price, $299, and the question the page exists to answer: which
 * engagements earn it and which ones do not. The bar is scaled to the PRICE
 * rather than to the widest row, so an engagement that overruns the price
 * visibly overruns its bar — underwater has to be seen, not inferred from a
 * minus sign three columns to the right.
 *
 * The binding constraint is not tokens. It is coach minutes, and the sort order
 * says so: the thinnest margins are at the top and every one of them is a coach
 * story.
 */
export const metadata: Metadata = {
  title: "Unit economics",
  description: "Modelled spend per engagement against the $299 price, sorted by margin.",
};

const PRICE = Number(LIST_PRICE_MICROS);

function fraction(micros: bigint): number {
  return Number(micros) / PRICE;
}

export default function CostPage() {
  const rows = [...costRows()].sort((a, b) => {
    const d = a.marginLoadedMicros - b.marginLoadedMicros;
    return d < 0n ? -1 : d > 0n ? 1 : 0;
  });
  const totals = costTotals(rows);

  const underwater = rows.filter((r) => r.underwater);
  const worst = rows[0];

  return (
    <div className="space-y-8">
      <PageHeading
        eyebrow="Unit economics"
        title="Spend against $299"
        lede={
          <>
            One flat price and three cost lines: model tokens, retrieval, and the coach minutes the
            engagement actually consumed. Sorted thinnest margin first, because the interesting engagements
            are the ones losing money.
          </>
        }
        right={
          <div className="text-right">
            <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">List price</p>
            <p className="tnum mt-1 font-display text-3xl leading-none tracking-tight">
              {formatMicros(LIST_PRICE_MICROS, 0)}
            </p>
          </div>
        }
      />

      <FixtureNote>
        <span className="font-medium">This deployment has no model key.</span> Not one request on this
        console was ever sent to a model, so the real spend to date is{" "}
        <span className="tnum">{formatMicros(0n, 2)}</span>. The token counts below are authored and every
        dollar figure is MODELLED from the rate card in <code className="font-mono">rates.ts</code> — they are
        internally consistent with each other and with nothing else. Nothing here was metered off an invoice.
        Coach minutes are likewise authored, at a fully-loaded{" "}
        <span className="tnum">{formatMicros(COACH_MICROS_PER_MINUTE, 2)}</span> per minute.
      </FixtureNote>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Blended loaded margin"
          value={formatBps(totals.marginLoadedBps)}
          tone={totals.marginLoadedMicros < 0n ? "critical" : "good"}
          note={`${formatMicros(totals.marginLoadedMicros, 2)} across ${rows.length} engagements at ${formatMicros(LIST_PRICE_MICROS, 0)} each.`}
        />
        <StatTile
          label="Underwater"
          value={String(totals.underwaterCount)}
          tone={totals.underwaterCount > 0 ? "critical" : "ink"}
          note={
            worst && worst.underwater
              ? `${worst.employerName} is the worst at ${formatMicros(worst.marginLoadedMicros, 2)}.`
              : "Every engagement covered its fully-loaded cost."
          }
        />
        <StatTile
          label="Coach minutes to break even"
          value={String(totals.minutesToBreakEven)}
          tone="medium"
          note="Past this many minutes on one engagement, the price is gone before a single token is spent. Coach time is the constraint, not the model."
        />
        <StatTile
          label="Modelled model spend"
          value={formatMicros(totals.llmMicros, 2)}
          note={`${formatMicros(totals.retrievalMicros, 2)} of retrieval and ${formatMicros(totals.coachMicros, 2)} of coach time sit alongside it.`}
        />
      </div>

      {underwater.length > 0 ? (
        <div role="alert" className="rounded-lg border border-critical/45 bg-critical/8 px-5 py-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-critical">
            {underwater.length} underwater {underwater.length === 1 ? "engagement" : "engagements"}
          </p>
          <ul className="mt-2 space-y-1.5">
            {underwater.map((r) => (
              <li key={r.engagementId} className="tnum text-[13px] leading-relaxed text-ink-soft">
                <Link
                  href={`/ops/runs/${r.engagementId}`}
                  className="font-mono text-[12px] text-accent underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {r.engagementId}
                </Link>{" "}
                {r.employerName} — {formatMicros(r.loadedMicros, 2)} of fully-loaded cost against{" "}
                {formatMicros(r.priceMicros, 0)}, on {r.coachMinutes} coach minutes
                {r.failedRunCount > 0 ? ` and ${r.failedRunCount} failed steps, all of them billed` : ""}.
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Panel
        title="Per engagement"
        subtitle="The bar is scaled to the price, not to the widest row. A bar that fills its track has eaten the whole $299; the tick marks where the price ran out."
      >
        <ScrollX label="Spend per engagement against the price">
          <table className="w-full min-w-[68rem] border-collapse text-left">
            <caption className="sr-only">
              Modelled spend per engagement against the $299 price, sorted by fully-loaded margin, thinnest
              first.
            </caption>
            <thead>
              <tr className="border-b border-rule text-[10px] uppercase tracking-[0.12em] text-ink-faint">
                <th scope="col" className="px-5 py-2.5 font-medium">Engagement</th>
                <th scope="col" className="px-5 py-2.5 font-medium">State</th>
                <th scope="col" className="px-5 py-2.5 font-medium">Spend against price</th>
                <th scope="col" className="px-5 py-2.5 text-right font-medium">Direct</th>
                <th scope="col" className="px-5 py-2.5 text-right font-medium">Loaded</th>
                <th scope="col" className="px-5 py-2.5 text-right font-medium">Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {rows.map((r) => {
                const segments: readonly CostSegment[] = [
                  { key: "llm", label: "model", fraction: fraction(r.llmMicros), text: formatMicros(r.llmMicros, 2) },
                  {
                    key: "retrieval",
                    label: "retrieval",
                    fraction: fraction(r.retrievalMicros),
                    text: formatMicros(r.retrievalMicros, 2),
                  },
                  {
                    key: "coach",
                    label: "coach",
                    fraction: fraction(r.coachMicros),
                    text: formatMicros(r.coachMicros, 2),
                  },
                ];
                return (
                  <tr key={r.engagementId} className={`align-top ${r.underwater ? "bg-critical/6" : ""}`}>
                    <th scope="row" className="px-5 py-4 font-normal">
                      <Link
                        href={`/ops/runs/${r.engagementId}`}
                        className="font-mono text-[12px] font-medium text-ink underline decoration-rule underline-offset-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        {r.engagementId}
                      </Link>
                      <p className="mt-1 text-[12px] text-ink">{r.employerName}</p>
                      <p className="tnum mt-0.5 text-[11px] text-ink-faint">
                        {r.roleTitle} · {r.operator ?? "unassigned"}
                      </p>
                    </th>
                    <td className="px-5 py-4">
                      <StateChip state={r.state} />
                      <p className="tnum mt-1.5 text-[11px] text-ink-faint">
                        {r.runCount} runs
                        {r.failedRunCount > 0 ? (
                          <span className="text-critical"> · {r.failedRunCount} failed</span>
                        ) : null}
                      </p>
                      <p className="tnum mt-0.5 text-[11px] text-ink-faint">
                        {formatTokens(r.tokensIn)} in · {formatTokens(r.tokensOut)} out
                      </p>
                      {r.inFlight ? (
                        <p className="mt-0.5 text-[11px] text-ink-faint">spend to date; not finished</p>
                      ) : null}
                    </td>
                    <td className="px-5 py-4">
                      <CostBar
                        segments={segments}
                        underwater={r.underwater}
                        priceText={formatMicros(r.priceMicros, 0)}
                        ariaLabel={`${r.employerName}: ${formatMicros(r.loadedMicros, 2)} of fully-loaded cost against a ${formatMicros(r.priceMicros, 0)} price, of which ${formatMicros(r.coachMicros, 2)} is ${r.coachMinutes} minutes of coach time.`}
                      />
                      <p className="tnum mt-1.5 text-[11px] text-ink-faint">
                        {r.coachMinutes} coach minutes
                      </p>
                    </td>
                    <td className="tnum px-5 py-4 text-right text-[13px] text-ink">
                      {formatMicros(r.directMicros, 2)}
                      <p className="mt-0.5 text-[10px] text-ink-faint">model + retrieval</p>
                    </td>
                    <td className="tnum px-5 py-4 text-right text-[13px] text-ink">
                      {formatMicros(r.loadedMicros, 2)}
                      <p className="mt-0.5 text-[10px] text-ink-faint">+ coach</p>
                    </td>
                    <td className="px-5 py-4 text-right">
                      {r.underwater ? (
                        <UnderwaterFlag marginText={formatMicros(r.marginLoadedMicros, 2)} />
                      ) : (
                        <span className="tnum text-[13px] font-semibold text-good">
                          {formatMicros(r.marginLoadedMicros, 2)}
                        </span>
                      )}
                      <p className="tnum mt-1 text-[11px] text-ink-faint">
                        {formatBps(r.marginLoadedBps)} loaded
                      </p>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-rule">
                <th scope="row" className="px-5 py-4 text-left text-[13px] font-semibold text-ink">
                  {rows.length} engagements
                </th>
                <td className="tnum px-5 py-4 text-[11px] text-ink-faint">
                  {formatMicros(totals.revenueMicros, 0)} of revenue
                </td>
                <td className="tnum px-5 py-4 text-[11px] text-ink-faint">
                  model {formatMicros(totals.llmMicros, 2)} · retrieval {formatMicros(totals.retrievalMicros, 2)} ·
                  coach {formatMicros(totals.coachMicros, 2)}
                </td>
                <td className="tnum px-5 py-4 text-right text-[13px] text-ink">
                  {formatMicros(totals.llmMicros + totals.retrievalMicros, 2)}
                </td>
                <td className="tnum px-5 py-4 text-right text-[13px] text-ink">
                  {formatMicros(totals.loadedMicros, 2)}
                </td>
                <td className="tnum px-5 py-4 text-right text-[13px] font-semibold text-ink">
                  {formatMicros(totals.marginLoadedMicros, 2)}
                  <p className="tnum mt-1 text-[11px] font-normal text-ink-faint">
                    {formatBps(totals.marginLoadedBps)} loaded
                  </p>
                </td>
              </tr>
            </tfoot>
          </table>
        </ScrollX>
      </Panel>

      <Panel title="The rate card these figures are modelled from">
        <dl className="grid gap-x-8 gap-y-4 px-5 py-4 text-[12px] leading-relaxed sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">Coach time</dt>
            <dd className="tnum mt-1 text-ink">
              {formatMicros(COACH_MICROS_PER_MINUTE, 2)} per minute, fully loaded
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">Retrieval</dt>
            <dd className="tnum mt-1 text-ink">
              {formatMicros(RETRIEVAL_MICROS_PER_FETCH, 3)} per fetch — parse and bandwidth on a free public
              filing
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">OCR</dt>
            <dd className="tnum mt-1 text-ink">{formatMicros(OCR_MICROS_PER_PAGE, 3)} per page</dd>
          </div>
          <div>
            <dt className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">Price</dt>
            <dd className="tnum mt-1 text-ink">{formatMicros(LIST_PRICE_MICROS, 0)} flat, per engagement</dd>
          </div>
        </dl>
        <p className="max-w-3xl px-5 pb-5 text-[12px] leading-relaxed text-ink-faint">
          Every figure is integer micros end to end — no float touches a cost, and the totals are the sum of
          the rows rather than a separately authored number. A retried step is billed on every attempt, which
          is why the engagements with retries sit at the top of this table.{" "}
          <Link
            href="/ops"
            className="text-accent underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Back to the queue
          </Link>
          .
        </p>
      </Panel>
    </div>
  );
}
