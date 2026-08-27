import type { RunState } from "@/demo/operator/types";
import { DisabledControl, Field } from "./primitives";
import { RunStateChip, runStateRail } from "./StateChip";

/**
 * Every `agent_run` for one engagement, in the order it was attempted.
 *
 * Formatted on the server. `Money.micros` is a bigint and cannot be a client
 * prop, so cost arrives here as a string and this component never does money
 * arithmetic.
 */
export interface RunCitationItem {
  readonly passageId: string;
  readonly publisher: string;
  readonly canonicalUri: string;
  readonly locator: string;
  readonly publishedAt: string | null;
  readonly fetchedAt: string;
  readonly storedQuote: string;
  readonly sourceQuote: string;
  readonly matches: boolean;
}

export interface RunTimelineItem {
  readonly id: string;
  readonly agentKey: string;
  readonly agentLabel: string;
  readonly purpose: string;
  readonly state: RunState;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly modelRequested: string;
  readonly modelServed: string;
  readonly servedNote: string | null;
  readonly contractVersion: string;
  readonly promptVersion: string;
  readonly policyVersion: string;
  readonly inputHash: string;
  readonly inputHashShort: string;
  readonly tokensInText: string;
  readonly tokensOutText: string;
  readonly tokensCachedText: string;
  readonly costText: string;
  readonly durationText: string;
  readonly startedAtText: string;
  readonly finishedAtText: string;
  readonly noDataReason: string | null;
  readonly error: { readonly code: string; readonly message: string; readonly permanent: boolean } | null;
  readonly citations: readonly RunCitationItem[];
}

const RERUN_REASON =
  "Re-running a step writes a new agent_run row and enqueues work. No database and no job runner are wired in this deployment, so the control would have nothing to write to.";

export function RunTimeline({ items }: { items: readonly RunTimelineItem[] }) {
  return (
    <ol className="divide-y divide-rule">
      {items.map((r) => (
        <li key={r.id} className="relative">
          <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-[3px] ${runStateRail(r.state)}`} />
          <article className="px-5 py-5 pl-6">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
              <h3 className="text-[15px] font-semibold tracking-tight text-ink">{r.agentLabel}</h3>
              <code className="rounded-sm bg-paper-sunken px-1.5 py-0.5 font-mono text-[10px] text-ink-faint">{r.agentKey}</code>
              <RunStateChip state={r.state} />
              <span className="tnum text-[11px] text-ink-faint">
                attempt {r.attempt} of {r.maxAttempts}
              </span>
              <span className="tnum ml-auto text-[13px] font-semibold text-ink">{r.costText}</span>
            </div>

            <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">{r.purpose}</p>

            {r.state === "no_data" && r.noDataReason ? (
              <div className="mt-3 rounded-md border border-low/40 bg-low/8 px-3.5 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-low">
                  Terminal: no data
                </p>
                <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{r.noDataReason}</p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-ink-faint">
                  This is a complete answer, not a broken step. The brief must say the source was checked and
                  had nothing, rather than quietly omitting it.
                </p>
              </div>
            ) : null}

            {r.state === "failed" && r.error ? (
              <div className="mt-3 rounded-md border border-critical/40 bg-critical/8 px-3.5 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-critical">
                  Failed · {r.error.code} · {r.error.permanent ? "permanent" : "retryable"}
                </p>
                <p className="mt-1 font-mono text-[12px] leading-relaxed text-ink-soft">{r.error.message}</p>
              </div>
            ) : null}

            {r.servedNote ? (
              <div className="mt-3 rounded-md border border-medium/40 bg-medium/8 px-3.5 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-medium">
                  Served by a different model than requested
                </p>
                <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{r.servedNote}</p>
              </div>
            ) : null}

            <dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-3.5 sm:grid-cols-3 lg:grid-cols-4">
              <Field label="Model requested">{r.modelRequested}</Field>
              <Field label="Model served (response.model)">
                <span className={r.modelServed === r.modelRequested ? "" : "font-semibold text-medium"}>
                  {r.modelServed}
                </span>
              </Field>
              <Field label="Contract / prompt / policy">
                {r.contractVersion} / {r.promptVersion} / {r.policyVersion}
              </Field>
              <Field label="Input hash" mono>
                <span title={r.inputHash}>{r.inputHashShort}</span>
              </Field>
              <Field label="Tokens in">{r.tokensInText}</Field>
              <Field label="Tokens out">{r.tokensOutText}</Field>
              <Field label="Tokens cached">{r.tokensCachedText}</Field>
              <Field label="Duration">{r.durationText}</Field>
              <Field label="Started">{r.startedAtText}</Field>
              <Field label="Finished">{r.finishedAtText}</Field>
            </dl>

            {r.citations.length > 0 ? (
              <div className="mt-4">
                <h4 className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">
                  Citations ({r.citations.length})
                </h4>
                <ul className="mt-2 space-y-2">
                  {r.citations.map((c) => (
                    <li key={c.passageId} className="rounded-md border border-rule bg-paper px-3.5 py-3">
                      <details>
                        <summary className="cursor-pointer list-none">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="text-[12px] font-medium text-ink">{c.publisher}</span>
                            <span className="tnum text-[11px] text-ink-faint">{c.locator}</span>
                            {c.matches ? (
                              <span className="rounded-sm border border-good/40 bg-good/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-good">
                                quote matches
                              </span>
                            ) : (
                              <span className="rounded-sm border border-critical/50 bg-critical/12 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-critical">
                                quote mismatch · blocks delivery
                              </span>
                            )}
                            <span className="ml-auto text-[11px] text-accent underline decoration-rule underline-offset-2">
                              open passage
                            </span>
                          </span>
                        </summary>
                        <div className="mt-3 space-y-3">
                          <div>
                            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-ink-faint">
                              Quoted span as stored on the run
                            </p>
                            <blockquote className="mt-1 border-l-2 border-rule pl-3 text-[13px] italic leading-relaxed text-ink-soft">
                              {c.storedQuote}
                            </blockquote>
                          </div>
                          {!c.matches ? (
                            <div>
                              <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-critical">
                                Source text at that locator today
                              </p>
                              <blockquote className="mt-1 border-l-2 border-critical/50 pl-3 text-[13px] italic leading-relaxed text-ink-soft">
                                {c.sourceQuote}
                              </blockquote>
                            </div>
                          ) : null}
                          <p className="tnum flex flex-wrap gap-x-3 text-[11px] text-ink-faint">
                            <a
                              href={c.canonicalUri}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-print-url
                              className="underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                            >
                              {c.canonicalUri}
                            </a>
                            {c.publishedAt ? <span>filed {c.publishedAt}</span> : null}
                            <span>retrieved {c.fetchedAt}</span>
                          </p>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="mt-4 print:hidden">
              <DisabledControl id={`rerun-${r.id}`} label="Re-run this step" reason={RERUN_REASON} />
            </div>
          </article>
        </li>
      ))}
    </ol>
  );
}
