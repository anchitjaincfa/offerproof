"use client";

import { useState } from "react";
import type { Gate, GateKey, GateStatus } from "@/demo/operator/types";

/**
 * THE APPROVAL GATE.
 *
 * Approval binds a CONTENT HASH, not a row id and not a timestamp. That is the
 * whole mechanism: an approval says "I, a named human, take responsibility for
 * exactly these bytes." Change one word and the bytes are different, so the
 * approval no longer describes anything that exists, and the gates that were
 * satisfied against the old bytes have to run again.
 *
 * The state machine is real and drivable here:
 *
 *   draft ──► red_team_failed ──(fix)──► review ──(approve)──► approved
 *                                          ▲                      │
 *                                          └──────(edit)──────────┘
 *
 * There is no database in this deployment, so the transitions below are local to
 * this page and reset on reload. The panel says so rather than implying a write.
 */

type Phase = "draft" | "red_team_failed" | "review" | "approved";

const PHASES: readonly { key: Phase; label: string }[] = [
  { key: "draft", label: "draft" },
  { key: "red_team_failed", label: "red_team_failed" },
  { key: "review", label: "review" },
  { key: "approved", label: "approved" },
];

export interface ApprovalGateProps {
  readonly operatorName: string;
  readonly currentVersionLabel: string;
  readonly currentVersionHash: string;
  readonly priorApproval: {
    readonly versionLabel: string;
    readonly versionHash: string;
    readonly approvedBy: string;
    readonly approvedAt: string;
  } | null;
  readonly gates: readonly Gate[];
  readonly blockingClaimId: string | null;
  /** A further coach edit that has not been applied yet, used to demonstrate invalidation. */
  readonly pendingEdit: { readonly label: string; readonly hash: string } | null;
}

export function ApprovalGate(props: ApprovalGateProps) {
  const initialStatuses = Object.fromEntries(props.gates.map((g) => [g.key, g.status])) as Record<GateKey, GateStatus>;
  const initialPhase: Phase = props.gates.some((g) => g.blocking && g.status === "fail") ? "red_team_failed" : "review";

  const [statuses, setStatuses] = useState<Record<GateKey, GateStatus>>(initialStatuses);
  const [phase, setPhase] = useState<Phase>(initialPhase);
  const [versionLabel, setVersionLabel] = useState(props.currentVersionLabel);
  const [versionHash, setVersionHash] = useState(props.currentVersionHash);
  const [boundHash, setBoundHash] = useState<string | null>(null);
  const [boundLabel, setBoundLabel] = useState<string | null>(null);
  const [log, setLog] = useState<readonly string[]>([]);
  const [editApplied, setEditApplied] = useState(false);

  const note = (s: string) => setLog((l) => [s, ...l].slice(0, 8));

  const blockingGates = props.gates.filter((g) => g.blocking);
  const failing = blockingGates.filter((g) => statuses[g.key] === "fail");
  const stale = blockingGates.filter((g) => statuses[g.key] === "stale");

  const priorVoid = props.priorApproval !== null && props.priorApproval.versionHash !== versionHash;

  let blockedReason: string | null = null;
  if (phase === "approved") {
    blockedReason = "Already approved at this content hash. Edit the brief to make a new approval possible.";
  } else if (failing.length > 0) {
    const g = failing[0];
    blockedReason = `${g.label} is failing: ${g.detail}`;
  } else if (stale.length > 0) {
    blockedReason = `The brief changed after the last gate run. ${stale.length} gate${stale.length === 1 ? "" : "s"} must re-run against the new content hash before anything can be approved.`;
  }

  const canApprove = blockedReason === null;

  function reanchor() {
    setStatuses((s) => ({ ...s, quote_match: "pass" }));
    setPhase("review");
    note(
      `${props.operatorName} re-anchored ${props.blockingClaimId ?? "the blocked claim"} to the current source text and attested to the match.`,
    );
  }

  function approve() {
    setBoundHash(versionHash);
    setBoundLabel(versionLabel);
    setPhase("approved");
    note(`${props.operatorName} approved ${versionLabel}, bound to ${versionHash.slice(0, 16)}…`);
  }

  function applyEdit() {
    if (!props.pendingEdit) return;
    setVersionLabel(props.pendingEdit.label);
    setVersionHash(props.pendingEdit.hash);
    setEditApplied(true);
    setPhase("review");
    setStatuses((s) => ({
      ...s,
      citation_coverage: "stale",
      number_trace: "stale",
      legal_language: "stale",
      quote_match: "stale",
    }));
    note(
      `Edit applied. The content hash changed, so the approval bound to the previous hash is void and every gate is stale.`,
    );
  }

  function rerunGates() {
    setStatuses((s) => {
      const next = { ...s };
      for (const k of Object.keys(next) as GateKey[]) if (next[k] === "stale") next[k] = "pass";
      return next;
    });
    note("Citation coverage, number trace, legal language and quote match re-ran against the new content hash. All pass.");
  }

  function reset() {
    setStatuses(initialStatuses);
    setPhase(initialPhase);
    setVersionLabel(props.currentVersionLabel);
    setVersionHash(props.currentVersionHash);
    setBoundHash(null);
    setBoundLabel(null);
    setEditApplied(false);
    setLog([]);
  }

  return (
    <div className="divide-y divide-rule">
      {/* State machine */}
      <div className="px-5 py-4">
        <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">Approval state</p>
        <ol className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-2">
          {PHASES.map((p, i) => (
            <li key={p.key} className="flex items-center gap-1.5">
              {i > 0 ? (
                <span aria-hidden="true" className="text-ink-faint">
                  &rarr;
                </span>
              ) : null}
              <span
                aria-current={phase === p.key ? "step" : undefined}
                className={`rounded-sm border px-2 py-1 font-mono text-[11px] ${
                  phase === p.key
                    ? p.key === "approved"
                      ? "border-good/50 bg-good/12 font-semibold text-good"
                      : p.key === "red_team_failed"
                        ? "border-critical/50 bg-critical/12 font-semibold text-critical"
                        : "border-accent/50 bg-accent-soft font-semibold text-accent-ink"
                    : "border-rule bg-paper-sunken text-ink-faint"
                }`}
              >
                {p.label}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-2.5 max-w-2xl text-[12px] leading-relaxed text-ink-faint">
          An edit after approval returns the brief to <code className="font-mono">review</code> and re-runs the
          citation, number-trace and legal-language gates. There is no path from{" "}
          <code className="font-mono">approved</code> to delivery that skips them.
        </p>
      </div>

      {/* Hashes */}
      <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
        <div>
          <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">
            Current draft · {versionLabel}
          </p>
          <p className="mt-1.5 break-all font-mono text-[11px] leading-relaxed text-ink">
            sha256:{versionHash}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">
            Approval bound to
          </p>
          {boundHash ? (
            <>
              <p className="mt-1.5 break-all font-mono text-[11px] leading-relaxed text-good">
                sha256:{boundHash}
              </p>
              <p className="mt-1 text-[11px] text-ink-faint">
                {boundLabel} · {props.operatorName} · this session
              </p>
            </>
          ) : props.priorApproval ? (
            <>
              <p
                className={`mt-1.5 break-all font-mono text-[11px] leading-relaxed ${
                  priorVoid ? "text-critical line-through decoration-critical/50" : "text-good"
                }`}
              >
                sha256:{props.priorApproval.versionHash}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-ink-faint">
                {props.priorApproval.versionLabel} · {props.priorApproval.approvedBy} ·{" "}
                {props.priorApproval.approvedAt}
              </p>
              {priorVoid ? (
                <p className="mt-1.5 rounded-sm border border-critical/45 bg-critical/10 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-critical">
                  Void · the brief changed after this approval
                </p>
              ) : null}
            </>
          ) : (
            <p className="mt-1.5 text-[12px] italic text-ink-faint">Never approved.</p>
          )}
        </div>
      </div>

      {/* Gates */}
      <ul className="divide-y divide-rule">
        {props.gates.map((g) => {
          const status = statuses[g.key];
          return (
            <li key={g.key} className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-5 py-3.5">
              <GateMark status={status} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-ink">{g.label}</p>
                <p className="mt-0.5 text-[12px] leading-relaxed text-ink-soft">
                  {status === "stale"
                    ? "Not evaluated against the current content hash. It must run again before this brief can be approved."
                    : status === "pass" && g.status === "fail"
                      ? "Re-anchored and re-checked by an operator this session."
                      : g.detail}
                </p>
              </div>
              <span
                className={`shrink-0 rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] ${
                  status === "pass"
                    ? "border-good/45 bg-good/10 text-good"
                    : status === "fail"
                      ? "border-critical/50 bg-critical/12 text-critical"
                      : "border-medium/45 bg-medium/12 text-medium"
                }`}
              >
                {status === "stale" ? "must re-run" : status}
              </span>
            </li>
          );
        })}
      </ul>

      {/* Controls */}
      <div className="px-5 py-4 print:hidden">
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex flex-col items-start gap-1.5">
            <button
              type="button"
              onClick={approve}
              disabled={!canApprove}
              aria-describedby={canApprove ? undefined : "approve-why"}
              title={blockedReason ?? undefined}
              className={
                canApprove
                  ? "rounded-md bg-ink px-4 py-2 text-[13px] font-medium text-paper transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  : "cursor-not-allowed rounded-md border border-rule bg-paper-sunken px-4 py-2 text-[13px] font-medium text-ink-faint"
              }
            >
              Approve and bind this hash
            </button>
            {blockedReason ? (
              <p id="approve-why" className="max-w-md text-[11px] leading-relaxed text-critical">
                <span className="font-semibold uppercase tracking-[0.1em]">Blocked · </span>
                {blockedReason}
              </p>
            ) : (
              <p className="max-w-md text-[11px] leading-relaxed text-ink-faint">
                Every blocking gate passes. Approving records {props.operatorName} against the hash above.
              </p>
            )}
          </div>

          {statuses.quote_match === "fail" ? (
            <button
              type="button"
              onClick={reanchor}
              className="rounded-md border border-rule px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-paper-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Re-anchor {props.blockingClaimId ?? "claim"} to the source
            </button>
          ) : null}

          {stale.length > 0 ? (
            <button
              type="button"
              onClick={rerunGates}
              className="rounded-md border border-rule px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-paper-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Re-run the gates
            </button>
          ) : null}

          {props.pendingEdit && !editApplied ? (
            <button
              type="button"
              onClick={applyEdit}
              className="rounded-md border border-rule px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-paper-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Apply a further edit
            </button>
          ) : null}

          <button
            type="button"
            onClick={reset}
            className="ml-auto rounded-md px-2.5 py-2 text-[12px] text-ink-faint underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Reset this panel
          </button>
        </div>

        <p className="mt-3 text-[11px] leading-relaxed text-ink-faint">
          These transitions are local to this page. With a database wired, each one would write an
          approval row carrying the operator, the timestamp and the content hash, and delivery would read
          that row rather than this component.
        </p>

        {log.length > 0 ? (
          <ol className="mt-3 space-y-1 border-t border-rule pt-3">
            {log.map((l, i) => (
              <li key={i} className="text-[11px] leading-relaxed text-ink-soft">
                <span aria-hidden="true" className="mr-1.5 text-ink-faint">
                  ·
                </span>
                {l}
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </div>
  );
}

function GateMark({ status }: { status: GateStatus }) {
  const tone = status === "pass" ? "text-good" : status === "fail" ? "text-critical" : "text-medium";
  return (
    <span className={`mt-0.5 shrink-0 ${tone}`} aria-hidden="true">
      {status === "pass" ? (
        <svg width="13" height="13" viewBox="0 0 13 13">
          <circle cx="6.5" cy="6.5" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.1" />
          <path d="M3.6 6.8 L5.6 8.8 L9.5 4.4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : status === "fail" ? (
        <svg width="13" height="13" viewBox="0 0 13 13">
          <circle cx="6.5" cy="6.5" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M4.3 4.3 L8.7 8.7 M8.7 4.3 L4.3 8.7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      ) : (
        <svg width="13" height="13" viewBox="0 0 13 13">
          <circle cx="6.5" cy="6.5" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.1" strokeDasharray="2.5 2.2" />
          <path d="M6.5 3.6 v3.4 l2.2 1.4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}
