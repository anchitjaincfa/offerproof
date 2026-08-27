"use client";

import { useState } from "react";
import type { PolicyName } from "@/contracts/policy";
import type { BriefComputation } from "@/demo/compute";
import type { EquityView, FindingView, QuestionView, ScriptView } from "@/demo/brief";
import { CountdownTimer } from "@/components/customer/CountdownTimer";
import { AskBreakdown, SectionHead } from "./AskBreakdown";
import { AskLadder } from "./AskLadder";
import { CitedFinding } from "./CitedFinding";
import { EvidenceConfidenceMeter, PolicyAggressivenessMeter } from "./ConfidenceMeter";
import { BriefNav, KeyNumbers } from "./KeyNumbers";
import { EquityPanel } from "./EquityPanel";
import { PolicySwitcher } from "./PolicySwitcher";
import { ProvenanceBanner, ProvenanceTag } from "./ProvenanceTag";
import { DeflectionTable, QuestionList } from "./QuestionList";
import { RoadmapCard } from "./RoadmapCard";
import { ScriptBlock } from "./ScriptBlock";
import { VerdictBanner } from "./VerdictBanner";

export interface BriefDocumentProps {
  readonly briefId: string;
  readonly employerName: string;
  readonly roleTitle: string;
  readonly level: string | null;
  readonly locationLabel: string | null;
  readonly candidateName: string;
  readonly deadlineIso: string | null;
  readonly preparedOn: string;
  readonly computation: BriefComputation;
  readonly findings: readonly FindingView[];
  readonly droppedFindingCount: number;
  readonly equity: EquityView;
  readonly equityUnknownExample: EquityView;
  readonly questions: readonly QuestionView[];
  readonly deflections: readonly { readonly says: string; readonly reply: string }[];
  readonly scripts: Readonly<Record<PolicyName, readonly ScriptView[]>>;
  readonly bannerText: string | null;
  readonly evidenceNote: string;
}

const PRINT_CSS = `
@media print {
  @page { size: letter; margin: 16mm 14mm; }
  html, body { background: #fff !important; color: #000 !important; }
  .op-noprint { display: none !important; }
  .op-brief section, .op-brief article, .op-brief table { break-inside: avoid; }
  .op-brief h2, .op-brief h3 { break-after: avoid; }
  .op-brief a { text-decoration: none; }
  .op-brief a[href^="http"]::after {
    content: " (" attr(href) ")";
    font-size: 9px;
    word-break: break-all;
  }
  .op-brief .op-page-break { break-before: page; }
  .op-brief [class*="overflow-x-auto"] { overflow: visible !important; }
  .op-brief table { width: 100% !important; min-width: 0 !important; font-size: 10px; }
}
`;

export function BriefDocument(props: BriefDocumentProps) {
  const [policy, setPolicy] = useState<PolicyName>("balanced");
  const view = props.computation.byPolicy[policy];

  return (
    <>
      <style>{PRINT_CSS}</style>
      {props.bannerText ? <ProvenanceBanner text={props.bannerText} /> : null}

      <main className="op-brief mx-auto max-w-5xl px-6 pb-24">
        {/* ---------------------------------------------------------- */}
        <header className="border-b border-rule py-8">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="min-w-0">
              <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.18em] text-accent">
                Offer brief · {props.briefId}
              </p>
              <h1 className="font-display text-4xl leading-[1.08] tracking-tight sm:text-5xl">
                {props.roleTitle}
                {props.level ? <span className="text-ink-faint"> · {props.level}</span> : null}
                <br />
                <span className="text-ink-soft">{props.employerName}</span>
              </h1>
              <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ink-faint">
                <span>{props.locationLabel ?? "Location not stated"}</span>
                <span aria-hidden="true">·</span>
                <span>Prepared for {props.candidateName}</span>
                <ProvenanceTag provenance="simulated" detail="candidate & offer" />
              </p>
              <p className="tnum mt-1.5 text-xs text-ink-faint">
                Prepared {props.preparedOn} · policy v{view.policyVersion}
              </p>
            </div>

            <div className="flex w-full flex-col gap-3 sm:w-auto sm:min-w-[240px]">
              <CountdownTimer deadlineIso={props.deadlineIso} />
              <button
                type="button"
                onClick={() => window.print()}
                className="op-noprint rounded-md border border-rule px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-paper-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Print / save as PDF
              </button>
            </div>
          </div>
        </header>

        {/* ---------------------------------------------------------- */}
        <div className="py-10">
          <VerdictBanner
            verdict={view.verdict}
            verdictLabel={view.verdictLabel}
            ruleId={view.ruleId}
            ruleName={view.ruleName}
            ruleStatement={view.ruleStatement}
          />
        </div>

        <div className="pb-10">
          <KeyNumbers view={view} normalization={props.computation.normalization} />
        </div>

        <BriefNav />

        {/* ---------------------------------------------------------- */}
        <div className="grid gap-4 border-t border-rule py-10 lg:grid-cols-2">
          <EvidenceConfidenceMeter value={view.evidenceConfidence} note={props.evidenceNote} />
          <PolicyAggressivenessMeter
            value={view.policyAggressiveness}
            note={`You chose ${view.policyLabel.toLowerCase()}. This is a posture, not a finding — it moves independently of how good the evidence is.`}
          />
          <p className="text-xs leading-relaxed text-ink-faint lg:col-span-2">
            These two are deliberately never combined. A hard ask on thin evidence and a hard ask on strong
            evidence are different situations, and a single blended score would hide exactly the difference you
            need to see before you send anything.
          </p>
        </div>

        {/* ---------------------------------------------------------- */}
        <div id="sec-ask" className="scroll-mt-4 border-t border-rule py-10">
          <div className="op-noprint mb-8">
            <PolicySwitcher views={props.computation.byPolicy} selected={policy} onSelect={setPolicy} />
          </div>
          <AskBreakdown view={view} normalization={props.computation.normalization} />
        </div>

        {/* ---------------------------------------------------------- */}
        <div id="sec-ladder" className="op-page-break scroll-mt-4 border-t border-rule py-10">
          <SectionHead
            eyebrow="The ladder"
            title="What to hold and what to trade"
            lede="Ordered so you know, before the call starts, which item you are willing to lose."
          />
          <AskLadder items={view.ladder} />
        </div>

        {/* ---------------------------------------------------------- */}
        <div id="sec-flags" className="op-page-break scroll-mt-4 border-t border-rule py-10">
          <SectionHead
            id="op-flags"
            eyebrow="Red flags"
            title="What the public record says about this employer"
            lede="Ranked by severity. Every entry carries the passage it came from, the filing it sits in and the date it was filed. Findings we could not tie to a retrievable passage are not shown."
          />
          <div className="space-y-4">
            {props.findings.map((f) => (
              <div key={f.key} id={`finding-${f.key}`} className="scroll-mt-20">
                <CitedFinding finding={f} />
              </div>
            ))}
          </div>
          {props.droppedFindingCount > 0 ? (
            <p className="mt-4 rounded-md border border-dashed border-rule px-4 py-3 text-xs leading-relaxed text-ink-faint">
              <span className="tnum font-medium text-ink-soft">{props.droppedFindingCount}</span> further finding
              {props.droppedFindingCount === 1 ? " was" : "s were"} produced during research and dropped before
              this page rendered, because {props.droppedFindingCount === 1 ? "it" : "they"} could not be tied to a
              retrievable quoted passage. We would rather show you a shorter list than an unfalsifiable one.
            </p>
          ) : null}
        </div>

        {/* ---------------------------------------------------------- */}
        <div id="sec-equity" className="op-page-break scroll-mt-4 border-t border-rule py-10">
          <SectionHead
            eyebrow="Equity"
            title="What the grant is actually worth"
            lede="Two cases, because they behave completely differently. The first is your offer. The second is the case we refuse to put a number on."
          />
          <div className="space-y-6">
            <EquityPanel equity={props.equity} />
            <div>
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
                For contrast — when we report <code className="font-mono text-medium">equity_value_unknown</code>
              </h3>
              <EquityPanel equity={props.equityUnknownExample} />
            </div>
          </div>
        </div>

        {/* ---------------------------------------------------------- */}
        <div id="sec-questions" className="op-page-break scroll-mt-4 border-t border-rule py-10">
          <SectionHead
            eyebrow="The twelve questions"
            title="What to ask, and why each one is on the list"
            lede="Tuned to this offer and this employer. Several are only askable because something is already on the public record."
          />
          <QuestionList questions={props.questions} />
        </div>

        {/* ---------------------------------------------------------- */}
        <div id="sec-script" className="op-page-break scroll-mt-4 border-t border-rule py-10">
          <SectionHead
            eyebrow="The script"
            title="The counter, in your words"
            lede="Same three asks at every tone setting. Pick the register you can actually deliver — a firm script read hesitantly is worse than a warm one read well."
          />
          <ScriptBlock key={policy} scripts={props.scripts[policy]} />

          <h3 className="mt-10 mb-4 text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
            When they push back
          </h3>
          <DeflectionTable rows={props.deflections} />
        </div>

        {/* ---------------------------------------------------------- */}
        <div className="op-noprint border-t border-rule py-10">
          <SectionHead
            eyebrow="Not built yet"
            title="What this brief does not do"
            lede="Listed rather than faked. Each of these would need something we do not have — data, a licence, or a human."
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <RoadmapCard
              title="Settlement forecast"
              what="A distribution of likely landing points for this counter, with a confidence interval."
              blocker="It needs outcome data from completed negotiations. We have none, and a forecast built without it would be a claim about employer behaviour dressed up as arithmetic."
              eta="After ~200 tracked outcomes"
            />
            <RoadmapCard
              title="Live rehearsal"
              what="A voice run-through of the call, with the recruiter deflections played back at you."
              blocker="No model is wired into this deployment, so a rehearsal here would be a canned script pretending to listen."
              eta="Pilot cohort 2"
            />
            <RoadmapCard
              title="Clause review"
              what="Line-by-line reading of the non-compete, the IP assignment and the arbitration clause."
              blocker="This is legal advice and we are not a law firm. It ships when a licensed reviewer is in the loop, or not at all."
            />
            <RoadmapCard
              title="Level-specific pay bands"
              what="A real band for this level in this metro, rather than a federal occupation series that stops at 90th percentile."
              blocker="No free public source publishes level-resolved bands. Until one does, the evidence meter stays honest about it."
            />
          </div>
        </div>

        {/* ---------------------------------------------------------- */}
        <footer className="border-t border-rule pt-8 text-xs leading-relaxed text-ink-faint">
          <p className="mb-2">
            Offerproof provides compensation research and negotiation coaching. It is not legal, tax, or
            financial advice, and it is not a law firm. The walk-away number in this brief is the one you gave
            us; we never invent one.
          </p>
          <p className="tnum">
            Brief {props.briefId} · policy v{view.policyVersion} · λ = {view.lambda.toFixed(2)} ·{" "}
            {view.ruleId} {view.ruleName}
          </p>
        </footer>
      </main>
    </>
  );
}
