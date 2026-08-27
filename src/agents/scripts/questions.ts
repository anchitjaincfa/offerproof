import type { Finding } from "@/contracts/evidence";
import type { ParsedOffer } from "@/contracts/offer";
import type { StrategyDecision } from "@/contracts/policy";
import type { OfferQuestion, QuestionCategory } from "./types";

export const QUESTION_COUNT = 12;

interface QuestionTemplate extends OfferQuestion {
  /** Higher wins when trimming to twelve. */
  readonly priority: number;
  readonly applies?: (ctx: QuestionContext) => boolean;
}

export interface QuestionContext {
  readonly offer: ParsedOffer;
  readonly decision: StrategyDecision;
  readonly findings: readonly Finding[];
}

function hasFinding(ctx: QuestionContext, kinds: readonly string[]): boolean {
  return ctx.findings.some((f) => kinds.includes(f.kind));
}

const POOL: readonly QuestionTemplate[] = [
  {
    id: "band_range",
    category: "band_and_level",
    priority: 100,
    text: "What is the full salary range for this level, and where does this offer sit within it?",
    why: "Establishes whether the number is a floor, a midpoint or a ceiling before you argue about it.",
  },
  {
    id: "level_criteria",
    category: "band_and_level",
    priority: 96,
    text: "How was the level decided, and what distinguishes it from the level above?",
    why: "When compensation is fixed by level, the level is the only lever that moves.",
  },
  {
    id: "band_refresh",
    category: "band_and_level",
    priority: 70,
    text: "When were the bands last recalibrated, and how often does that happen?",
    why: "A band set eighteen months ago is a stale instrument, and saying so is not a criticism.",
  },
  {
    id: "equity_basis",
    category: "equity",
    priority: 95,
    applies: (ctx) => ctx.offer.equity !== null && ctx.offer.equity.instrument !== "none",
    text: "What valuation basis was used for the equity figure you quoted, and as of what date?",
    why: "A grant quoted at the preferred price and one quoted at 409A are not the same offer.",
  },
  {
    id: "equity_units",
    category: "equity",
    priority: 92,
    applies: (ctx) => ctx.offer.equity !== null && ctx.offer.equity.instrument !== "none",
    text: "How many units is the grant, and what is the total share count those units are measured against?",
    why: "Units without a denominator cannot be valued, and the denominator is rarely volunteered.",
  },
  {
    id: "equity_vesting",
    category: "equity",
    priority: 88,
    applies: (ctx) => ctx.offer.equity !== null && ctx.offer.equity.instrument !== "none",
    text: "What is the vesting schedule — the cliff, the cadence after it, and how much of the grant releases in each year?",
    why: "Two grants with the same headline value vest very differently; a 10/20/30/40 schedule moves real value past the point most people leave.",
  },
  {
    id: "equity_refresh",
    category: "equity",
    priority: 80,
    applies: (ctx) => ctx.offer.equity !== null && ctx.offer.equity.instrument !== "none",
    text: "What have refresh grants looked like at this level over the past two review cycles?",
    why: "The initial grant is the smaller half of the equity conversation.",
  },
  {
    id: "equity_exercise",
    category: "equity",
    priority: 74,
    applies: (ctx) =>
      ctx.offer.equity !== null && ["ISO", "NSO", "options_unspecified"].includes(ctx.offer.equity.instrument),
    text: "What is the post-termination exercise window, and has it ever been extended?",
    why: "A ninety-day window can make vested options unrealisable in practice.",
  },
  {
    id: "bonus_attainment",
    category: "bonus",
    priority: 90,
    text: "What has actual bonus attainment been against target for this team over the last two cycles?",
    why: "A target bonus is a forecast; attainment history is the measurement.",
  },
  {
    id: "bonus_proration",
    category: "bonus",
    priority: 66,
    text: "Is the first-year bonus prorated from the start date, and is it guaranteed at any level?",
    why: "A partial first year quietly removes a slice of the package you were shown.",
  },
  {
    id: "review_cycle",
    category: "process",
    priority: 86,
    text: "When is the first compensation review, and what is the earliest date an adjustment could take effect?",
    why: "Where the number cannot move now, the timing of the next review is the substitute ask.",
  },
  {
    id: "approval_owner",
    category: "process",
    priority: 84,
    text: "Who approves an adjustment beyond the standard range, and what do they need to see?",
    why: "Tells you whether you are negotiating with the decision-maker or briefing an advocate.",
  },
  {
    id: "written_terms",
    category: "process",
    priority: 78,
    text: "Which parts of what we have discussed will appear in the written offer, and which are verbal?",
    why: "Anything not in the document is not part of the offer, however sincerely it was said.",
  },
  {
    id: "role_scope",
    category: "role",
    priority: 82,
    text: "What are the first two quarters expected to deliver, and who judges whether they were delivered?",
    why: "Scope is the anchor for a level argument and the earliest warning of a mismatch.",
  },
  {
    id: "role_backfill",
    category: "role",
    priority: 60,
    text: "Is this a new role or a backfill, and if a backfill, why did the previous holder leave?",
    why: "A repeatedly refilled seat is a fact about the seat, not about you.",
  },
  {
    id: "team_size",
    category: "role",
    priority: 58,
    text: "How large is the team today, and how large was it twelve months ago?",
    why: "A concrete, answerable question that reveals direction without asking anyone to editorialise.",
  },
  {
    id: "stability_hiring",
    category: "stability",
    priority: 87,
    applies: (ctx) => hasFinding(ctx, ["layoff_event", "warn_filing", "restructuring_charge", "going_concern"]),
    text: "Is this role covered by any current restructuring or hiring-plan review, and if so, until when?",
    why: "Asks about the disclosed programme without asking anyone to characterise the company.",
  },
  {
    id: "stability_leadership",
    category: "stability",
    priority: 76,
    applies: (ctx) => hasFinding(ctx, ["leadership_change"]),
    text: "Who will this role report to in six months, and is that reporting line expected to change?",
    why: "A reporting line is checkable; a question about a named departure is not answerable by a recruiter.",
  },
  {
    id: "stability_funding",
    category: "stability",
    priority: 64,
    applies: (ctx) => hasFinding(ctx, ["funding_event", "going_concern"]),
    text: "What is the current funding position for this team's headcount through the next fiscal year?",
    why: "Budget horizon is a plain operational fact and is usually answered plainly.",
  },
  {
    id: "start_date",
    category: "logistics",
    priority: 62,
    text: "How much flexibility is there on the start date, and does it affect anything else in the package?",
    why: "Start date is often the cheapest concession available and can be traded.",
  },
  {
    id: "relocation_terms",
    category: "logistics",
    priority: 56,
    text: "Are there clawback conditions on the signing bonus or relocation, and over what period?",
    why: "A clawback converts a headline number into a loan you did not agree to.",
  },
  {
    id: "work_mode",
    category: "logistics",
    priority: 54,
    applies: (ctx) => ctx.offer.workMode !== "onsite",
    text: "Is the current work-location expectation documented, and what process would change it?",
    why: "Remote and hybrid terms move quietly; the process for changing them is the real term.",
  },
  {
    id: "deadline_process",
    category: "process",
    priority: 94,
    applies: (ctx) => ctx.offer.deadlineAt !== null,
    text: "What happens procedurally if I need a few more days past the stated decision date?",
    why: "Asks the deadline's status directly rather than testing it by going silent.",
  },
];

/**
 * Exactly twelve questions, chosen deterministically: applicable ones ranked by
 * priority, ties broken by id so two runs of the same offer produce the same
 * list. Twelve is the contract, so the pool is padded from the general set
 * rather than allowed to come up short.
 */
export function buildQuestions(ctx: QuestionContext): readonly OfferQuestion[] {
  const applicable = POOL.filter((q) => (q.applies ? q.applies(ctx) : true));
  const sorted = [...applicable].sort((a, b) =>
    b.priority !== a.priority ? b.priority - a.priority : a.id.localeCompare(b.id),
  );
  const chosen = sorted.slice(0, QUESTION_COUNT);
  if (chosen.length < QUESTION_COUNT) {
    const chosenIds = new Set(chosen.map((q) => q.id));
    const filler = [...POOL]
      .filter((q) => !chosenIds.has(q.id))
      .sort((a, b) => (b.priority !== a.priority ? b.priority - a.priority : a.id.localeCompare(b.id)));
    chosen.push(...filler.slice(0, QUESTION_COUNT - chosen.length));
  }
  return chosen.map((q) => ({ id: q.id, category: q.category, text: q.text, why: q.why }));
}

export function categoriesPresent(questions: readonly OfferQuestion[]): readonly QuestionCategory[] {
  return [...new Set(questions.map((q) => q.category))];
}
