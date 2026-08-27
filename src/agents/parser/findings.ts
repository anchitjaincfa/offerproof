/**
 * Findings the parser can make from the document alone.
 *
 * The construction enforces the rule: a finding is BUILT FROM a matched span, so
 * a finding with no passage is not merely filtered out afterwards - it cannot be
 * constructed in the first place. Every statement is phrased as what the document
 * says, never as a judgement about the employer.
 */

import type { Finding, Severity } from "@/contracts/evidence";
import type { ParsedOffer } from "@/contracts/offer";

import type { Recorder } from "./record";
import { firstMatchOf } from "./scan";
import { squash } from "./text";
import { isBackloaded } from "./vesting";

interface ClauseRule {
  readonly key: string;
  readonly kind: Finding["kind"];
  readonly severity: Severity;
  readonly title: string;
  readonly patterns: readonly RegExp[];
  /** Written from the matched text; must describe, not conclude. */
  readonly statement: (quoted: string) => string;
  readonly materiality: Finding["materiality"];
  readonly confidence: number;
  /**
   * Suppresses the finding when it matches the quoted text. "This draw is
   * guaranteed and will not be recovered" contains every keyword of a recoverable
   * draw and means the exact opposite, so keyword presence alone is not enough.
   */
  readonly unless?: RegExp;
}

const CLAUSE_RULES: readonly ClauseRule[] = [
  {
    key: "signing_bonus_clawback",
    kind: "contract_clause",
    severity: "high",
    title: "Signing bonus carries a repayment condition",
    patterns: [
      /\b(?:sign(?:ing|-on)\s+bonus|bonus)[^.\n]{0,160}\b(?:repay|repayment|claw-?back|refund|reimburse)\b[^.\n]{0,120}/i,
      /\b(?:repay|claw-?back|refund)[^.\n]{0,120}\b(?:sign(?:ing|-on)\s+bonus)\b[^.\n]{0,120}/i,
    ],
    statement: (q) => `The letter conditions repayment of the signing bonus on continued employment: "${q}"`,
    materiality: "material",
    confidence: 0.85,
  },
  {
    key: "relocation_clawback",
    kind: "contract_clause",
    severity: "medium",
    title: "Relocation payment carries a repayment condition",
    patterns: [
      /\brelocation[^.\n]{0,160}\b(?:repay|repayment|claw-?back|refund|reimburse\s+the\s+company)\b[^.\n]{0,120}/i,
    ],
    statement: (q) => `The letter conditions repayment of relocation assistance: "${q}"`,
    materiality: "material",
    confidence: 0.82,
  },
  {
    key: "exploding_offer",
    kind: "contract_clause",
    severity: "high",
    title: "Offer states an expiry",
    patterns: [
      /\bthis\s+offer\s+(?:will\s+)?expires?\b[^.\n]{0,120}/i,
      /\bwithdrawn\s+if\s+not\s+(?:accepted|signed|returned)\b[^.\n]{0,120}/i,
      /\boffer\s+(?:is\s+)?(?:only\s+)?(?:valid|open)\s+(?:until|through|for)\b[^.\n]{0,120}/i,
    ],
    statement: (q) => `The offer states a deadline after which it lapses: "${q}"`,
    materiality: "material",
    confidence: 0.9,
  },
  {
    key: "non_compete",
    kind: "contract_clause",
    severity: "high",
    title: "Non-compete or non-solicitation obligation referenced",
    patterns: [
      /\bnon-?compet(?:e|ition)\b[^.\n]{0,140}/i,
      /\bnon-?solicit(?:ation)?\b[^.\n]{0,140}/i,
      /\brestrictive\s+covenants?\b[^.\n]{0,140}/i,
    ],
    statement: (q) => `The letter references a post-employment restriction: "${q}"`,
    materiality: "material",
    confidence: 0.85,
  },
  {
    key: "mandatory_arbitration",
    kind: "contract_clause",
    severity: "medium",
    title: "Mandatory arbitration referenced",
    patterns: [
      /\b(?:binding\s+)?arbitration\b[^.\n]{0,140}/i,
      /\bclass\s+action\s+waiver\b[^.\n]{0,140}/i,
    ],
    statement: (q) => `The letter references dispute resolution by arbitration: "${q}"`,
    materiality: "contextual",
    confidence: 0.85,
  },
  {
    key: "at_will",
    kind: "contract_clause",
    severity: "low",
    title: "Employment is at will",
    patterns: [/\bat-?will\s+employ(?:ment|ee)\b[^.\n]{0,140}/i, /\bemployment\s+is\s+at-?will\b[^.\n]{0,140}/i],
    statement: (q) => `The letter states the employment relationship is at will: "${q}"`,
    materiality: "contextual",
    confidence: 0.9,
  },
  {
    key: "recoverable_draw",
    kind: "contract_clause",
    severity: "high",
    title: "Draw is recoverable against future commission",
    patterns: [
      /(?<!non-)(?<!non )\brecoverable\s+draw\b[^.\n]{0,140}/i,
      /\bdraw[^.\n]{0,80}\b(?:recovered|recouped|repaid\s+(?:out\s+of|from)|offset\s+against\s+future\s+commission)\b[^.\n]{0,100}/i,
    ],
    unless: /\bnot\b|\bnever\b|\bnon-?recoverable\b|\bguaranteed\b/i,
    statement: (q) =>
      `The draw is repaid out of later commission rather than being additional pay: "${q}"`,
    materiality: "material",
    confidence: 0.88,
  },
  {
    key: "bonus_discretionary",
    kind: "contract_clause",
    severity: "medium",
    title: "Bonus is discretionary",
    patterns: [
      /\bbonus\b[^.\n]{0,100}\b(?:is\s+)?(?:entirely\s+|wholly\s+|solely\s+)?discretionary\b[^.\n]{0,100}/i,
      /\bdiscretionary\s+(?:annual\s+)?bonus\b[^.\n]{0,120}/i,
    ],
    statement: (q) => `The letter describes the bonus as discretionary rather than contractual: "${q}"`,
    materiality: "material",
    confidence: 0.85,
  },
  {
    key: "equity_board_approval",
    kind: "equity_term",
    severity: "medium",
    title: "Equity grant is subject to board approval",
    patterns: [
      /\b(?:grant|award|equity|options?|RSUs?)\b[^.\n]{0,120}\bsubject\s+to\s+(?:the\s+)?(?:approval\s+of\s+the\s+)?board\b[^.\n]{0,100}/i,
      /\bsubject\s+to\s+approval\s+by\s+the\s+Board\s+of\s+Directors\b[^.\n]{0,100}/i,
    ],
    statement: (q) => `The equity grant is not yet granted; it is contingent on board approval: "${q}"`,
    materiality: "material",
    confidence: 0.85,
  },
];

export function buildFindings(text: string, offer: ParsedOffer, rec: Recorder): Finding[] {
  const findings: Finding[] = [];

  for (const rule of CLAUSE_RULES) {
    const hit = firstMatchOf(text, rule.patterns);
    if (hit === null) continue;
    const quoted = squash(text.slice(hit.span.start, hit.span.end));
    if (rule.unless !== undefined && rule.unless.test(quoted)) continue;
    const passageId = rec.passage(hit.span, rule.title);
    findings.push({
      key: `parser:${rule.key}`,
      agentKey: "parser",
      kind: rule.kind,
      severity: rule.severity,
      title: rule.title,
      statement: rule.statement(quoted),
      confidence: rule.confidence,
      materiality: rule.materiality,
      passageIds: [passageId],
      provenance: "user_supplied",
    });
  }

  findings.push(...equityFindings(text, offer, rec));
  return findings;
}

function equityFindings(text: string, offer: ParsedOffer, rec: Recorder): Finding[] {
  const equity = offer.equity;
  if (equity === null) return [];
  const out: Finding[] = [];

  if (equity.quotedBasis === "preferred_price") {
    const hit = firstMatchOf(text, [
      /\b(?:preferred|Series\s+[A-Z]-?\d?|most\s+recent\s+(?:financing|round|raise)|priced\s+round|post-?money)\b[^.\n]{0,160}/i,
    ]);
    if (hit !== null) {
      out.push({
        key: "parser:equity_quoted_at_preferred_price",
        agentKey: "parser",
        kind: "equity_term",
        severity: "critical",
        title: "Equity is valued at the preferred share price",
        statement:
          "The letter values the equity grant using the price paid in the most recent preferred financing. " +
          "Preferred stock carries a liquidation preference that the common stock or options in this grant do not, " +
          `so the two are not the same per-share price: "${squash(text.slice(hit.span.start, hit.span.end))}"`,
        confidence: 0.9,
        materiality: "material",
        passageIds: [rec.passage(hit.span, "equity valuation basis")],
        provenance: "user_supplied",
      });
    }
  }

  const vesting = equity.vesting;
  if (vesting !== null && vesting.acceleration === "single_trigger") {
    const hit = firstMatchOf(text, [/\bsingle[- ]trigger\b[^.\n]{0,140}/i, /\baccelerat\w+[^.\n]{0,140}/i]);
    if (hit !== null) {
      out.push({
        key: "parser:equity_single_trigger",
        agentKey: "parser",
        kind: "equity_term",
        severity: "good",
        title: "Vesting accelerates on a change of control alone",
        statement: `The letter provides single-trigger acceleration: "${squash(text.slice(hit.span.start, hit.span.end))}"`,
        confidence: 0.85,
        materiality: "material",
        passageIds: [rec.passage(hit.span, "acceleration")],
        provenance: "user_supplied",
      });
    }
  }

  if (vesting !== null && isBackloaded(vesting.totalMonths, vesting.tranches)) {
    const hit = firstMatchOf(text, [/\bback-?loaded\b[^.\n]{0,140}/i, /\d{1,2}\s*%[^.\n]{0,60}(?:year|yr)[^.\n]{0,60}/i]);
    if (hit !== null) {
      out.push({
        key: "parser:equity_backloaded_vesting",
        agentKey: "parser",
        kind: "equity_term",
        severity: "medium",
        title: "Vesting is back-loaded",
        statement:
          "The vesting schedule delivers less than an even share of the grant in the early years: " +
          `"${squash(text.slice(hit.span.start, hit.span.end))}"`,
        confidence: 0.8,
        materiality: "material",
        passageIds: [rec.passage(hit.span, "vesting shape")],
        provenance: "user_supplied",
      });
    }
  }

  if (equity.strike !== null && (equity.instrument === "ISO" || equity.instrument === "NSO" || equity.instrument === "options_unspecified")) {
    const hit = firstMatchOf(text, [/\b(?:exercise|strike)\s+price\b[^.\n]{0,140}/i]);
    if (hit !== null) {
      out.push({
        key: "parser:equity_has_strike_price",
        agentKey: "parser",
        kind: "equity_term",
        severity: "medium",
        title: "Grant is options with an exercise price",
        statement:
          "The grant is options rather than shares, so realising value requires paying the exercise price and the " +
          `shares being worth more than it at that time: "${squash(text.slice(hit.span.start, hit.span.end))}"`,
        confidence: 0.85,
        materiality: "material",
        passageIds: [rec.passage(hit.span, "strike price")],
        provenance: "user_supplied",
      });
    }
  }

  return out;
}
