/**
 * Assembles the fixture into the exact shape the brief components render.
 *
 * Nothing here reaches a database, a network, or a model. If this module can be
 * imported, the demo renders — which is the point: there is no key and no seeded
 * database in this deployment, and no surface is allowed to spin forever.
 */
import type { Finding, Passage, SourceRef, Severity } from "@/contracts/evidence";
import type { PolicyName } from "@/contracts/policy";
import { money } from "@/domain/money/money";
import { amount, computeBrief, type Amount, type BriefComputation, type PolicyView } from "./compute";
import {
  DEMO_ATTAINMENT_PRIOR,
  DEMO_CANDIDATE,
  DEMO_DISCLOSED_BASE_CEILING,
  DEMO_FINDINGS,
  DEMO_GRANT_PRICE_USD,
  DEMO_OFFER,
  DEMO_PASSAGES,
  DEMO_PREFERENCES,
  DEMO_SOURCES,
  DEMO_UNCITED_FINDING,
  EVIDENCE_RETRIEVED_AT,
} from "./fixture";

export const DEMO_BANNER_TEXT =
  `Offer and candidate are simulated. Employer evidence is real: every quoted passage below was ` +
  `matched character-for-character against the cited SEC filing or BLS data file on ${EVIDENCE_RETRIEVED_AT}.`;

/* ------------------------------------------------------------------ */
/* Computation                                                         */
/* ------------------------------------------------------------------ */

export const DEMO_COMPUTATION: BriefComputation = computeBrief({
  baseSalary: money(205_000),
  bonusPct: 0.15,
  attainmentPrior: DEMO_ATTAINMENT_PRIOR,
  fixedRecurring: money(0),
  oneTimeCash: money(15_000),
  equityUnits: 30_000,
  equityQuotedValue: money(243_600),
  equityQuotedBasis: "public_market",
  disclosedBaseCeiling: DEMO_DISCLOSED_BASE_CEILING,
  prefs: DEMO_PREFERENCES,
  // Strong on employer condition (primary filings), weak on band mapping
  // (no Staff-level series exists in the public data). One number, honestly low.
  evidenceConfidence: 0.62,
});

/* ------------------------------------------------------------------ */
/* Citations                                                           */
/* ------------------------------------------------------------------ */

export interface CitationView {
  readonly passageId: string;
  readonly exactText: string;
  readonly sourceName: string;
  readonly sourceUri: string;
  readonly publishedAt: string | null;
  readonly fetchedAt: string;
  readonly locator: string;
  readonly provenance: SourceRef["provenance"];
}

export interface FindingView {
  readonly key: string;
  readonly severity: Severity;
  readonly title: string;
  readonly statement: string;
  readonly confidence: number;
  readonly materiality: "material" | "contextual";
  readonly citations: readonly CitationView[];
}

const SEVERITY_RANK: Readonly<Record<Severity, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  good: 4,
};

function locatorText(p: Passage): string {
  return Object.entries(p.locator)
    .map(([k, v]) => `${k}: ${v}`)
    .join(" · ");
}

/**
 * The rule that makes the product honest: a finding with no retrievable passage
 * does not render. It is dropped here, once, rather than being conditionally
 * hidden in six different components.
 */
export function toFindingViews(
  findings: readonly Finding[],
  passages: readonly Passage[],
  sources: readonly SourceRef[],
): readonly FindingView[] {
  const passageById = new Map(passages.map((p) => [p.id, p]));
  const sourceByKey = new Map(sources.map((s) => [s.key, s]));

  const out: FindingView[] = [];
  for (const f of findings) {
    const citations: CitationView[] = [];
    for (const id of f.passageIds) {
      const p = passageById.get(id);
      if (!p) continue;
      const s = sourceByKey.get(p.sourceKey);
      if (!s) continue;
      citations.push({
        passageId: p.id,
        exactText: p.exactText,
        sourceName: s.publisher,
        sourceUri: s.canonicalUri,
        publishedAt: s.publishedAt,
        fetchedAt: s.fetchedAt,
        locator: locatorText(p),
        provenance: s.provenance,
      });
    }
    if (citations.length === 0) continue; // no citation, no render
    out.push({
      key: f.key,
      severity: f.severity,
      title: f.title,
      statement: f.statement,
      confidence: f.confidence,
      materiality: f.materiality,
      citations,
    });
  }
  return out.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

export const DEMO_FINDING_VIEWS = toFindingViews(
  [...DEMO_FINDINGS, DEMO_UNCITED_FINDING],
  DEMO_PASSAGES,
  DEMO_SOURCES,
);

export const DEMO_DROPPED_FINDING_COUNT =
  [...DEMO_FINDINGS, DEMO_UNCITED_FINDING].length - DEMO_FINDING_VIEWS.length;

/* ------------------------------------------------------------------ */
/* Equity                                                              */
/* ------------------------------------------------------------------ */

export type EquityValueState = "computed" | "equity_value_unknown" | "none";

export interface EquityView {
  readonly state: EquityValueState;
  readonly instrument: string;
  readonly units: number | null;
  readonly pricePerUnit: number | null;
  readonly basis: string;
  readonly quotedValue: Amount | null;
  readonly annualized: Amount | null;
  readonly vestingMonths: number;
  readonly cliffMonths: number;
  readonly acceleration: string;
  readonly note: string;
  /** Only populated in the unknown case. */
  readonly discountFloor: Amount | null;
  readonly discountCeiling: Amount | null;
  readonly overstatementLow: Amount | null;
  readonly overstatementHigh: Amount | null;
  readonly provenance: "simulated" | "public_real";
}

export const DEMO_EQUITY: EquityView = {
  state: "computed",
  instrument: "RSU",
  units: DEMO_OFFER.equity?.units ?? null,
  pricePerUnit: DEMO_GRANT_PRICE_USD,
  basis: "Public market close on the quote date",
  quotedValue: amount(money(243_600)),
  annualized: amount(money(60_900)),
  vestingMonths: 48,
  cliffMonths: 12,
  acceleration: "Not stated in the letter",
  note:
    "The employer is listed, so the grant can be valued: 30,000 units × $8.12 = $243,600, or $60,900 a year across a four-year vest. That number is knowable — but it is not money until it vests, and the 12-month cliff means none of it is yours until October 2027.",
  discountFloor: null,
  discountCeiling: null,
  overstatementLow: null,
  overstatementHigh: null,
  provenance: "simulated",
};

/**
 * The other case, and the one that costs people the most money.
 *
 * A private employer quotes the grant at the PREFERRED price — the price the last
 * investor paid for a senior security with liquidation preference and protective
 * provisions. Your common shares carry none of that. The 409A common valuation is
 * typically a 10–30%+ discount to the last preferred round, so the headline number
 * on the offer letter overstates what you are actually being handed.
 *
 * We do not know the 409A. So we report `equity_value_unknown` and show the band.
 */
export const DEMO_EQUITY_UNKNOWN: EquityView = {
  state: "equity_value_unknown",
  instrument: "RSU",
  units: 40_000,
  pricePerUnit: 14.2,
  basis: "Last preferred round price",
  quotedValue: amount(money(568_000)),
  annualized: null,
  vestingMonths: 48,
  cliffMonths: 12,
  acceleration: "Double-trigger",
  note:
    "The employer quoted 40,000 units at $14.20 — the preferred price — for a headline of $568,000. Preferred stock is a senior security. You are being granted common. Until the employer discloses the current 409A common valuation, the value of this grant is not computable and we will not print a number as if it were.",
  discountFloor: amount(money(397_600)),
  discountCeiling: amount(money(511_200)),
  overstatementLow: amount(money(56_800)),
  overstatementHigh: amount(money(170_400)),
  provenance: "simulated",
};

/* ------------------------------------------------------------------ */
/* The twelve questions                                                */
/* ------------------------------------------------------------------ */

export interface QuestionView {
  readonly n: number;
  readonly group: "The band" | "The employer" | "The terms" | "The team";
  readonly question: string;
  readonly why: string;
  readonly evidenceKey: string | null;
}

export const DEMO_QUESTIONS: readonly QuestionView[] = [
  {
    n: 1,
    group: "The band",
    question: "What is the full base range for L6 in New York, floor and ceiling?",
    why: "You were told a ceiling of $232,000 verbally. Getting the floor as well tells you where in the band $205,000 actually sits, and whether the ceiling you were quoted is the band ceiling or the ceiling for this requisition.",
    evidenceKey: null,
  },
  {
    n: 2,
    group: "The band",
    question: "Is $232,000 the band ceiling, or the ceiling on approval you personally hold?",
    why: "These are different constraints and only one of them is fixed. Recruiters routinely quote their own approval limit as if it were the band.",
    evidenceKey: null,
  },
  {
    n: 3,
    group: "The band",
    question: "What did the last two people hired at this level in this location come in at?",
    why: "Asks for a distribution rather than a policy. Many employers will answer this when they will not answer question 1.",
    evidenceKey: null,
  },
  {
    n: 4,
    group: "The band",
    question: "What was the actual bonus payout percentage for the last two cycles, company-wide?",
    why: "Your offer credits a 15% target. We discount it to 80% attainment because it is discretionary. Their number replaces our assumption, in either direction.",
    evidenceKey: null,
  },
  {
    n: 5,
    group: "The employer",
    question: "The May 2024 filing discloses a roughly 15% reduction in force. Was this team or this function affected?",
    why: "It is on the public record, so asking is not impolite — it is diligence. The answer, and the manner of the answer, tells you a great deal.",
    evidenceKey: "f-restructure-2024",
  },
  {
    n: 6,
    group: "The employer",
    question: "Has this requisition been open before, or is it a backfill?",
    why: "A backfill created by the reduction disclosed in the filings is a different job from a growth hire, and carries a different risk of a second cycle.",
    evidenceKey: "f-restructure-2024",
  },
  {
    n: 7,
    group: "The employer",
    question: "Who will this role report to in six months, given the CEO transition disclosed in a separate filing the same day?",
    why: "Leadership change reliably propagates down two levels. Your hiring manager may not be your manager by the time your cliff arrives.",
    evidenceKey: "f-ceo-2024",
  },
  {
    n: 8,
    group: "The terms",
    question: "Will you prorate the signing-bonus clawback monthly instead of full repayment at 12 months?",
    why: "This is the term most likely to hurt you, and the one recruiters most often have discretion over. Prorating costs the employer almost nothing.",
    evidenceKey: null,
  },
  {
    n: 9,
    group: "The terms",
    question: "Does the RSU grant carry double-trigger acceleration on a change of control?",
    why: "The letter is silent. Silence means whatever the plan document says, and you have not been shown the plan document.",
    evidenceKey: null,
  },
  {
    n: 10,
    group: "The terms",
    question: "Can the 12-month cliff be shortened to a 6-month cliff with quarterly vesting after?",
    why: "Zero headline cost to them. Given the disclosed reduction cycles, it materially reduces the chance you work a year and leave with nothing.",
    evidenceKey: "f-restructure-2022",
  },
  {
    n: 11,
    group: "The terms",
    question: "Will you put a three-month severance floor for a no-cause termination inside 18 months in writing?",
    why: "Ask plainly and without justifying it. If they ask why, the answer is that it is a standard protection you request; you do not need to cite the filings out loud.",
    evidenceKey: "f-indebtedness",
  },
  {
    n: 12,
    group: "The team",
    question: "How many engineers were on this team 18 months ago, and how many are on it today?",
    why: "The single most informative question on this list, and the hardest to deflect. It converts a public-record disclosure into a fact about the job you would actually be doing.",
    evidenceKey: "f-restructure-2024",
  },
];

/* ------------------------------------------------------------------ */
/* Deflections                                                         */
/* ------------------------------------------------------------------ */

export const DEMO_DEFLECTIONS: readonly { readonly says: string; readonly reply: string }[] = [
  {
    says: "This is already at the top of the band.",
    reply:
      "You mentioned $232,000 as the ceiling for L6 here, and the offer is at $205,000. Help me understand the gap between those two numbers.",
  },
  {
    says: "We do not negotiate. This is our best and final.",
    reply:
      "Understood on base. Then let us look at the signing bonus and the grant, which usually sit under a different approval. Which of those has room?",
  },
  {
    says: "The equity is where the upside is.",
    reply:
      "I agree it matters, which is why I would like the vesting cliff shortened and the acceleration terms in writing. Upside I cannot reach for twelve months is not upside yet.",
  },
  {
    says: "We need an answer by Tuesday.",
    reply:
      "I want to say yes and I want to do it properly. I can give you a decision by Thursday. Is that workable, or is Tuesday a hard system constraint?",
  },
  {
    says: "Everyone at your level comes in at this number.",
    reply:
      "That is useful. What did the last two hires at this level in New York come in at? If it is uniform, that settles it for me.",
  },
  {
    says: "Are you saying you would turn this down over $27,000?",
    reply:
      "I am saying $232,000 is the number where I sign today without reservation. I would rather tell you my number than negotiate at you.",
  },
  {
    says: "I would have to go back to the hiring committee for that.",
    reply: "Please do. What would you need from me to make that case well?",
  },
  {
    says: "Compensation is reviewed annually anyway.",
    reply:
      "Then a starting number that is $27,000 low compounds for as long as I am here. That is exactly why I am asking now rather than at review.",
  },
];

/* ------------------------------------------------------------------ */
/* Counter script — generated from the same numbers as the ask         */
/* ------------------------------------------------------------------ */

export type Tone = "warm" | "balanced" | "firm";

export interface ScriptView {
  readonly tone: Tone;
  readonly label: string;
  readonly subject: string;
  readonly body: string;
}

function script(v: PolicyView, tone: Tone): ScriptView {
  const base = v.requestedBaseSalary.text;
  const signing = v.requests.find((r) => r.axis === "B_one_time_cash")?.absoluteAsk.text ?? "—";
  const equity = v.requests.find((r) => r.axis === "C_equity")?.absoluteAsk.text ?? "—";

  const openers: Record<Tone, string> = {
    warm:
      "Thank you for this — I really enjoyed meeting the team, and I want to be straightforward with you about where I am.",
    balanced: "Thank you for the offer. I want to work here, and I want to get the number right so we both move quickly.",
    firm: "Thank you for the offer. I am ready to accept, subject to compensation. Here is what that takes.",
  };

  const closers: Record<Tone, string> = {
    warm:
      "If the base is genuinely fixed, tell me and I will work with you on the other two. I would rather solve this together than trade emails.",
    balanced:
      "If base is capped, I am open to solving it through the signing bonus and the grant instead. Tell me which lever you have.",
    firm:
      "If base cannot move, say so directly and I will tell you what the other two would have to do. I would like to close this by the end of the week.",
  };

  const asks = [
    `— Base salary at ${base}. You mentioned the ceiling for this level in New York is $232,000; this puts me at it.`,
    `— Signing bonus at ${signing}, prorated monthly rather than full repayment at twelve months.`,
    `— Equity grant at ${equity} over the four years, with the cliff shortened to six months.`,
  ].join("\n");

  const middle =
    tone === "firm"
      ? "I have been specific rather than vague so you can take this straight to approval."
      : "I have kept this to three items so it is easy to take to approval.";

  return {
    tone,
    label: tone === "warm" ? "Warm" : tone === "balanced" ? "Even" : "Firm",
    subject: `Staff Software Engineer offer — ${DEMO_CANDIDATE.name}`,
    body: `${openers[tone]}\n\n${middle}\n\n${asks}\n\n${closers[tone]}\n\nBest,\n${DEMO_CANDIDATE.name}`,
  };
}

export function scriptsFor(v: PolicyView): readonly ScriptView[] {
  return [script(v, "warm"), script(v, "balanced"), script(v, "firm")];
}

export const DEMO_SCRIPTS: Readonly<Record<PolicyName, readonly ScriptView[]>> = {
  assertive: scriptsFor(DEMO_COMPUTATION.byPolicy.assertive),
  balanced: scriptsFor(DEMO_COMPUTATION.byPolicy.balanced),
  conservative: scriptsFor(DEMO_COMPUTATION.byPolicy.conservative),
};
