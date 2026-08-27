import type { Severity } from "@/contracts/evidence";
import type { Durations } from "./duration";
import type { ClauseRuleId, RuleContext } from "./types";

export interface PatternDef {
  readonly label: string;
  readonly re: RegExp;
}

export interface EscalationInput {
  /** Lowercased clause text, for DETECTION ONLY. It is never copied into output. */
  readonly text: string;
  readonly durations: Durations;
  readonly labels: ReadonlySet<string>;
  readonly ctx: RuleContext;
}

export interface Escalation {
  readonly severity?: Severity;
  readonly note: string;
  readonly observationOverride?: string;
  readonly whatToAskOverride?: string;
}

export interface RuleDef {
  readonly id: ClauseRuleId;
  readonly title: string;
  readonly baseSeverity: Severity;
  readonly patterns: readonly PatternDef[];
  /** States what the text CONTAINS. Never what a court would do with it. */
  readonly observation: string;
  readonly whatToAsk: string;
  readonly escalate?: (input: EscalationInput) => readonly Escalation[];
}

const has = (labels: ReadonlySet<string>, ...names: string[]): boolean =>
  names.some((n) => labels.has(n));

/**
 * The rule set.
 *
 * Each rule reports THREE things and nothing else: what the text contains, what
 * to ask for, and a referral to counsel. No rule states, implies, or hints at how
 * a clause would be treated by a court or a regulator — see PROHIBITED_PHRASES.
 */
export const RULES: readonly RuleDef[] = [
  {
    id: "non_compete",
    title: "Post-employment competition restriction",
    baseSeverity: "high",
    patterns: [
      { label: "non_compete_term", re: /\bnon[-\s]?compet\w*/i },
      { label: "restrictive_covenant", re: /\brestrictive covenants?\b/i },
      { label: "shall_not_compete", re: /\b(?:shall|will|agree(?:s)? to) not[^.]{0,120}\bcompet\w*/i },
      { label: "engage_in_competing_business", re: /engage in[^.]{0,60}(?:competing|competitive)[^.]{0,40}(?:business|activity|enterprise)/i },
    ],
    observation:
      "The reviewed text contains a covenant limiting where and for whom you may work after this role ends.",
    whatToAsk:
      "Ask for the restriction to be narrowed to named competitors and a defined geography, for the shortest " +
      "term the employer will accept, and for the period to be paid if it applies at all.",
    escalate: ({ durations, text }) => {
      const out: Escalation[] = [];
      if (durations.maxMonths !== null && durations.maxMonths >= 12) {
        out.push({
          severity: "critical",
          note: `The restriction runs for a stated period of ${Math.round(durations.maxMonths)} months or more.`,
        });
      }
      if (/\b(?:worldwide|globally|any (?:geograph|territor|jurisdiction|location|country))/i.test(text)) {
        out.push({
          severity: "critical",
          note: "No geographic limit is stated; the restriction is written to apply anywhere.",
        });
      }
      if (/\bany (?:competitor|company|business|employer)\b/i.test(text)) {
        out.push({
          severity: "critical",
          note: "The restricted set is written broadly rather than as a list of named competitors.",
        });
      }
      return out;
    },
  },
  {
    id: "ip_assignment",
    title: "Intellectual property assignment",
    baseSeverity: "medium",
    patterns: [
      { label: "assign_inventions", re: /assign\w*[^.]{0,90}(?:invention|intellectual property|work product|discover\w+)/i },
      { label: "work_made_for_hire", re: /works? made for hire/i },
      { label: "all_inventions", re: /\b(?:all|any)\s+(?:inventions|intellectual property|copyrights)\b/i },
    ],
    observation: "The reviewed text assigns intellectual property to the employer.",
    whatToAsk:
      "Ask to attach a schedule of prior inventions before signing, and to narrow the assignment to work " +
      "created with company resources or within the scope of the role.",
    escalate: ({ text }) => {
      const out: Escalation[] = [];
      if (/\b(?:prior|pre[-\s]?existing|previously (?:conceived|created|made))/i.test(text)) {
        out.push({ severity: "high", note: "The assignment reaches work created before this role began." });
      }
      if (/(?:outside|off)[^.]{0,40}(?:work|business|company)\s+hours|whether or not[^.]{0,80}(?:during|using|company)/i.test(text)) {
        out.push({
          severity: "high",
          note: "The assignment is written to reach work created outside working hours or without company resources.",
        });
      }
      return out;
    },
  },
  {
    id: "arbitration_class_waiver",
    title: "Arbitration and class or collective action waiver",
    baseSeverity: "high",
    patterns: [
      { label: "arbitration", re: /\barbitrat\w+/i },
      { label: "class_waiver", re: /\b(?:class|collective)\s+(?:action|arbitration)|class or collective/i },
      { label: "jury_waiver", re: /waiv\w+[^.]{0,80}(?:trial by jury|jury trial|right to a jury)/i },
    ],
    observation: "The reviewed text routes disputes to arbitration rather than to court.",
    whatToAsk:
      "Ask whether the obligation is mutual, who pays the arbitrator's fees, whether harassment and " +
      "discrimination claims are carved out, and whether the class or collective waiver can be removed.",
    escalate: ({ labels }) => {
      const out: Escalation[] = [];
      if (has(labels, "class_waiver")) {
        out.push({
          severity: "critical",
          note: "A class or collective action waiver appears alongside the arbitration obligation.",
        });
      }
      if (has(labels, "jury_waiver")) {
        out.push({ severity: "critical", note: "A jury trial waiver appears in the same text." });
      }
      return out;
    },
  },
  {
    id: "clawback",
    title: "Clawback or recoupment of paid compensation",
    baseSeverity: "high",
    patterns: [
      { label: "clawback_term", re: /\bclaw[-\s]?back\w*/i },
      { label: "recoupment", re: /\brecoup\w*/i },
      { label: "repay_compensation", re: /repay[^.]{0,90}(?:bonus|signing|equity|award|incentive|compensation)/i },
      { label: "forfeit_compensation", re: /forfeit\w*[^.]{0,80}(?:bonus|equity|award|incentive)/i },
    ],
    observation:
      "The reviewed text lets the employer recover compensation that has already been paid, under stated conditions.",
    whatToAsk:
      "Ask for the trigger to be limited to a financial restatement or proven misconduct, for a stated time " +
      "limit, and for any repayment to be net of taxes you have already paid.",
    escalate: ({ durations, text }) => {
      const out: Escalation[] = [];
      if (durations.maxMonths === null) {
        out.push({
          severity: "critical",
          note: "No time limit on the recovery period appears in the text.",
        });
      } else if (durations.maxMonths >= 36) {
        out.push({
          severity: "critical",
          note: `The recovery period runs to a stated ${Math.round(durations.maxMonths)} months.`,
        });
      }
      if (/\b(?:sole|absolute) discretion\b/i.test(text)) {
        out.push({ severity: "critical", note: "The trigger is written as the employer's sole discretion." });
      }
      return out;
    },
  },
  {
    id: "severance",
    title: "Severance",
    baseSeverity: "good",
    patterns: [
      { label: "severance", re: /\bseverance\b/i },
      { label: "pay_in_lieu", re: /pay(?:ment)? in lieu of notice/i },
    ],
    observation: "The reviewed text provides for severance.",
    whatToAsk:
      "Ask for the amount, what triggers it, whether it survives a change of control, and whether it is " +
      "conditioned on signing a release.",
    escalate: ({ text }) => {
      if (/\bno severance\b|not entitled to severance|severance[^.]{0,50}(?:shall not|will not|is not)|at[- ]will[^.]{0,60}no severance/i.test(text)) {
        return [
          {
            severity: "medium",
            note: "Severance is addressed in order to state that none is provided.",
            observationOverride: "The reviewed text addresses severance in order to state that none is provided.",
            whatToAskOverride:
              "Ask for a stated severance floor tied to tenure, and for it to apply on a termination without cause.",
          },
        ];
      }
      return [];
    },
  },
  {
    id: "notice_period",
    title: "Notice period on resignation",
    baseSeverity: "low",
    patterns: [
      { label: "notice_period_term", re: /\bnotice period\b/i },
      { label: "written_notice", re: /\b(?:\d{1,3}|one|two|three|four|six|eight|twelve)[-\s]*(?:days|weeks|months)['’]?\s*(?:prior\s+)?(?:written\s+)?notice\b/i },
      { label: "garden_leave", re: /\bgarden(?:ing)? leave\b/i },
    ],
    observation: "The reviewed text requires notice before you may leave the role.",
    whatToAsk:
      "Ask what the notice obligation means in practice, whether any garden leave is paid at full " +
      "compensation, and whether the period can be shortened by agreement.",
    escalate: ({ durations }) => {
      if (durations.maxDays !== null && durations.maxDays >= 60) {
        return [
          {
            severity: "medium",
            note: `The stated notice period is ${Math.round(durations.maxDays)} days or longer, which constrains when you can start elsewhere.`,
          },
        ];
      }
      return [];
    },
  },
  {
    id: "pto_accrual_cap",
    title: "Paid time off accrual limit",
    baseSeverity: "low",
    patterns: [
      { label: "accrual_cap", re: /accru\w+[^.]{0,90}(?:cap(?:ped)?|maximum|ceiling|limit)/i },
      { label: "pto_forfeiture", re: /(?:paid time off|vacation|pto)[^.]{0,110}(?:cap|forfeit|lapse|not (?:be )?(?:paid|carried))/i },
      { label: "use_it_or_lose_it", re: /use[-\s]?it[-\s]?or[-\s]?lose[-\s]?it/i },
    ],
    observation:
      "The reviewed text limits how much paid time off can accrue, or what happens to unused time.",
    whatToAsk:
      "Ask what happens to accrued and unused time on termination, whether the cap can be raised, and " +
      "whether the balance is paid out.",
    escalate: ({ text }) => {
      if (/forfeit|not (?:be )?paid out|no payout|will not be paid|lapse/i.test(text)) {
        return [{ severity: "medium", note: "Unused time is stated to be forfeited rather than paid out." }];
      }
      return [];
    },
  },
  {
    id: "relocation_repayment",
    title: "Relocation repayment obligation",
    baseSeverity: "medium",
    patterns: [
      { label: "relocation_repayment", re: /reloca\w+[^.]{0,170}(?:repay|refund|reimburse the company|prorat)/i },
      { label: "repay_relocation", re: /repay[^.]{0,90}reloca\w+/i },
      { label: "relocation_agreement", re: /relocation (?:repayment )?agreement/i },
    ],
    observation:
      "The reviewed text requires relocation assistance to be repaid if you leave within a stated period.",
    whatToAsk:
      "Ask for the repayment to be prorated monthly, waived on a termination without cause, and for the " +
      "window to be twelve months or less.",
    escalate: ({ durations, text }) => {
      const out: Escalation[] = [];
      if (durations.maxMonths !== null && durations.maxMonths >= 24) {
        out.push({
          severity: "high",
          note: `The repayment window runs to a stated ${Math.round(durations.maxMonths)} months.`,
        });
      }
      if (/(?:full|entire) amount|in full/i.test(text) && !/prorat/i.test(text)) {
        out.push({ severity: "high", note: "Repayment is written as the full amount rather than prorated." });
      }
      return out;
    },
  },
  {
    id: "exploding_offer",
    title: "Decision deadline",
    baseSeverity: "medium",
    patterns: [
      { label: "exploding_offer", re: /explod\w+ offer/i },
      { label: "offer_expires", re: /(?:this )?offer[^.]{0,70}(?:expire|withdraw|rescind|lapse)\w*/i },
      { label: "respond_within", re: /respond (?:within|by)[^.]{0,50}(?:hours?|days?|business days?)/i },
      { label: "valid_until", re: /(?:valid|open|available) (?:until|for|through)\b/i },
    ],
    observation: "The reviewed text states a deadline after which the offer is withdrawn.",
    whatToAsk:
      "Ask for an extension in writing, naming the specific date you need and why. A deadline is a " +
      "negotiating position, not a fact of nature.",
    escalate: ({ ctx, durations }) => {
      const out: Escalation[] = [];
      const days = ctx.daysToDecide ?? null;
      if (days !== null && days <= 1) {
        out.push({ severity: "critical", note: `You have ${days} day or less to decide.` });
      } else if (days !== null && days <= 3) {
        out.push({ severity: "high", note: `You have ${days} days to decide.` });
      } else if (days === null && durations.maxDays !== null && durations.maxDays <= 3) {
        out.push({
          severity: "high",
          note: `The text states a window of ${Math.round(durations.maxDays)} days or less.`,
        });
      }
      return out;
    },
  },
];

export function ruleById(id: ClauseRuleId): RuleDef | undefined {
  return RULES.find((r) => r.id === id);
}
