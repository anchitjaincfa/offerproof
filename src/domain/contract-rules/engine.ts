import type { Severity } from "@/contracts/evidence";
import { extractDurations } from "./duration";
import { RULES, type RuleDef } from "./rules";
import {
  ANALYSIS_DISCLAIMER,
  type ClauseAnalysis,
  type ClauseFinding,
  type ClauseInput,
  type ClauseSpan,
  type RuleContext,
  SEVERITY_RANK,
} from "./types";

/** Highest (most severe) of two severities. */
function worse(a: Severity, b: Severity): Severity {
  return SEVERITY_RANK[a] <= SEVERITY_RANK[b] ? a : b;
}

function globalize(re: RegExp): RegExp {
  // A fresh RegExp per scan: a shared /g/ literal carries lastIndex between calls,
  // which makes results depend on how many clauses were scanned before this one.
  return new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
}

function spansFor(rule: RuleDef, clause: ClauseInput): ClauseSpan[] {
  const spans: ClauseSpan[] = [];
  for (const pattern of rule.patterns) {
    for (const m of clause.text.matchAll(globalize(pattern.re))) {
      if (m.index === undefined) continue;
      spans.push({
        clauseId: clause.id,
        start: m.index,
        end: m.index + m[0].length,
        patternLabel: pattern.label,
      });
    }
  }
  return spans;
}

function jurisdictionLabel(state: string | null): string {
  const s = state?.trim();
  return s && s.length > 0 ? s : "your jurisdiction";
}

/**
 * The single sentence every finding ends on.
 *
 * This engine describes and refers. It does not conclude. The wording is fixed
 * rather than generated so that no rule can drift into an opinion.
 */
export function counselNoteFor(state: string | null): string {
  return `Clauses of this type are frequently challenged in ${jurisdictionLabel(state)}; have counsel review.`;
}

/**
 * Run every rule over every clause.
 *
 * Findings are keyed by RULE, not by clause: three paragraphs that each mention
 * arbitration are one finding with three spans, not three findings. Output is
 * sorted by severity and then by rule id, so the order in which clauses arrive
 * can never change the result.
 */
export function analyzeClauses(
  clauses: readonly ClauseInput[],
  ctx: RuleContext = { state: null },
): ClauseAnalysis {
  const findings: ClauseFinding[] = [];

  for (const rule of RULES) {
    const spans: ClauseSpan[] = [];
    const matchedTexts: string[] = [];
    for (const clause of clauses) {
      const found = spansFor(rule, clause);
      if (found.length > 0) {
        spans.push(...found);
        matchedTexts.push(clause.text);
      }
    }
    if (spans.length === 0) continue;

    const labels = new Set(spans.map((s) => s.patternLabel));
    // Detection reads the joined text; nothing from it is ever copied into output.
    const haystack = matchedTexts.join("\n").toLowerCase();
    const durations = extractDurations(haystack);

    let severity = rule.baseSeverity;
    let observation = rule.observation;
    let whatToAsk = rule.whatToAsk;
    const escalations: string[] = [];
    for (const e of rule.escalate?.({ text: haystack, durations, labels, ctx }) ?? []) {
      if (e.severity) severity = worse(severity, e.severity);
      if (e.observationOverride) observation = e.observationOverride;
      if (e.whatToAskOverride) whatToAsk = e.whatToAskOverride;
      escalations.push(e.note);
    }

    findings.push({
      ruleId: rule.id,
      severity,
      title: rule.title,
      observation,
      whatToAsk,
      counselNote: counselNoteFor(ctx.state),
      spans: [...spans].sort(
        (a, b) =>
          a.clauseId.localeCompare(b.clauseId) ||
          a.start - b.start ||
          a.patternLabel.localeCompare(b.patternLabel),
      ),
      patternLabels: [...labels].sort(),
      statedMonths: durations.maxMonths === null ? null : Math.round(durations.maxMonths),
      escalations: [...escalations].sort(),
    });
  }

  findings.sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.ruleId.localeCompare(b.ruleId),
  );

  const severityCounts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, good: 0 };
  for (const f of findings) severityCounts[f.severity] += 1;

  return {
    findings,
    overallSeverity: findings.length > 0 ? findings[0]!.severity : null,
    severityCounts,
    clausesReviewed: clauses.length,
    disclaimer: ANALYSIS_DISCLAIMER,
  };
}
