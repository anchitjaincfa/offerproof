import type { Finding } from "@/contracts/evidence";
import { formatUSD } from "@/domain/money/money";
import { asMoney, type Calculation, type Claim, type RenderedNumber } from "@/evidence/claim";
import { findProhibitedLegalLanguage } from "@/agents/company/language";
import { ANCHOR_CALC_ID } from "@/agents/strategist/calculations";
import { buildQuestions } from "./questions";
import { buildRebuttals, DEFLECTION_KEYS } from "./rebuttals";
import {
  toneBand,
  type CounterEmail,
  type EmployerClaimRef,
  type OfferQuestion,
  type PhoneScript,
  type Rebuttal,
  type ScriptInput,
  type ScriptPack,
  type ToneBand,
} from "./types";

export const SCRIPTS_AGENT_KEY = "scripts";

/**
 * Phrases the delivered scripts must never contain: a threat, a fabricated
 * competing offer, or a legal assertion. Checked structurally after rendering,
 * not merely avoided by careful writing.
 */
export const PROHIBITED_SCRIPT_PHRASES: readonly string[] = [
  "i have another offer",
  "i have a competing offer",
  "another company has offered",
  "i'll walk",
  "i will walk away",
  "or i'm gone",
  "or i quit",
  "take it or leave it",
  "final offer",
  "you have to",
  "i'll have to escalate",
  "i'll go to hr",
  "my lawyer",
  "i'll take legal action",
];

const OPENERS: Readonly<Record<ToneBand, string>> = {
  warm: "Thank you for the offer — I'm genuinely enthusiastic about the role and the team.",
  balanced: "Thank you for the offer. I'm keen on the role and I'd like to close on the terms.",
  firm: "Thank you for the offer. I want to move forward, and there's one thing to settle first.",
};

const ASK_LEAD: Readonly<Record<ToneBand, string>> = {
  warm: "Would you be able to look at the base salary? Based on what I've been able to establish for this scope, I was hoping we could get to",
  balanced: "I'd like to ask you to revisit the base salary. For this scope, the figure I'm asking for is",
  firm: "I'd like the base salary revisited. For the scope we've discussed, the figure I need to see is",
};

const CLOSERS: Readonly<Record<ToneBand, string>> = {
  warm: "Whatever you're able to do, I appreciate you taking another look, and I'm happy to talk it through whenever suits you.",
  balanced: "Happy to talk it through whenever suits you. If we can settle this, I'm ready to sign.",
  firm: "If we can settle this, I'm ready to sign. Let me know when you've had a chance to take it back.",
};

/**
 * THE SCRIPT WRITER.
 *
 * Fully template-driven, so it produces its complete output with no model key.
 * Personalisation comes from the StrategyDecision and the offer, not from
 * generation: the anchor is the engine's number, the employer facts are finding
 * statements copied verbatim, and every substitution point is a named field.
 */
export function runScriptWriter(input: ScriptInput): ScriptPack {
  const tone = clamp01(input.tone ?? 0.5);
  const band = toneBand(tone);
  const calcById = new Map(input.calculations.map((c) => [c.id, c]));
  const numbers: RenderedNumber[] = [];

  const anchorCalc = calcById.get(ANCHOR_CALC_ID);
  const anchorValue = anchorCalc ? asMoney(anchorCalc.outputs.requestedBaseSalary) : null;
  if (!anchorValue) {
    throw new Error(
      `script writer: ${ANCHOR_CALC_ID}.requestedBaseSalary is required — the anchor is never invented here`,
    );
  }
  const anchorText = formatUSD(anchorValue);
  numbers.push({ rendered: anchorText, calculationId: ANCHOR_CALC_ID, outputPath: "requestedBaseSalary" });

  const employerClaims = selectEmployerClaims(input.findings);

  // An employer fact is copied verbatim from a finding statement, and that
  // statement carries figures of its own (accession numbers, dates, amounts).
  // Recording the statement as a calculation output makes those figures
  // traceable to the finding rather than looking like prose we typed.
  const findingCalculations: Calculation[] = employerClaims.map((c) => ({
    id: `finding:${c.findingKey}`,
    label: "Finding statement quoted verbatim",
    policyVersion: null,
    inputs: { findingKey: c.findingKey },
    outputs: { statement: c.text },
  }));
  for (const c of employerClaims) {
    numbers.push({
      rendered: c.text,
      calculationId: `finding:${c.findingKey}`,
      outputPath: "statement",
    });
  }
  const questions = buildQuestions({
    offer: input.offer,
    decision: input.decision,
    findings: input.findings,
  });
  const rebuttals = buildRebuttals(band);

  const email = buildEmail(input, band, anchorText, employerClaims);
  const phone = buildPhoneScript(input, band, anchorText, employerClaims);

  const claims = buildClaims(input, email, phone, numbers, employerClaims);

  return {
    email,
    phone,
    questions,
    rebuttals,
    anchorText,
    employerClaims,
    claims,
    calculations: [...input.calculations, ...findingCalculations],
  };
}

/**
 * Employer facts enter the scripts ONLY as a verbatim copy of a finding's
 * statement. There is no template that describes the employer in its own words,
 * so a script cannot contain an employer claim the research did not produce.
 */
function selectEmployerClaims(findings: readonly Finding[]): readonly EmployerClaimRef[] {
  return findings
    .filter((f) => f.materiality === "material" && f.passageIds.length > 0)
    .slice(0, 3)
    .map((f) => ({ findingKey: f.key, text: f.statement }));
}

function buildEmail(
  input: ScriptInput,
  band: ToneBand,
  anchorText: string,
  employerClaims: readonly EmployerClaimRef[],
): CounterEmail {
  const recruiter = input.recruiterName?.trim() || "there";
  const candidate = input.candidateName?.trim() || "";
  const role = input.offer.roleTitle;
  const employer = input.offer.employerName;

  const paragraphs: string[] = [];
  paragraphs.push(`Hi ${recruiter},`);
  paragraphs.push(`${OPENERS[band]} The ${role} role at ${employer} is what I want to be doing next.`);

  // THE ANCHOR APPEARS EXACTLY ONCE. Repeating it invites the recruiter to
  // treat the second mention as a separate, softer request.
  paragraphs.push(`${ASK_LEAD[band]} ${anchorText}.`);

  const secondary = input.decision.componentRequests.filter((r) => r.axis !== "A_recurring_cash");
  if (secondary.length > 0) {
    paragraphs.push(
      `Alongside that, I'd like to discuss ${listOf(secondary.map((r) => r.label.toLowerCase()))}.`,
    );
  }

  if (employerClaims.length > 0) {
    paragraphs.push(
      `A couple of things I noted from the public filings, purely so my questions aren't a surprise: ` +
        employerClaims.map((c) => c.text).join(" "),
    );
  }

  if (input.offer.deadlineAt) {
    // The deadline is ACKNOWLEDGED, never ignored and never tested by silence.
    paragraphs.push(
      `I have the ${input.offer.deadlineAt} decision date noted and I'm working to it — I'd rather come back to you with a clear answer than let it slip.`,
    );
  }

  paragraphs.push(CLOSERS[band]);
  paragraphs.push(candidate ? `Best,\n${candidate}` : "Best,");

  return {
    subject: `${role} offer — one question on the package`,
    body: paragraphs.join("\n\n"),
    tone: input.tone ?? 0.5,
    band,
  };
}

function buildPhoneScript(
  input: ScriptInput,
  band: ToneBand,
  anchorText: string,
  employerClaims: readonly EmployerClaimRef[],
): PhoneScript {
  const employer = input.offer.employerName;
  const sections = [
    {
      id: "open",
      heading: "Open (15 seconds)",
      lines: [
        `"Thanks for making the time. I'm excited about the ${input.offer.roleTitle} role — I want to work through the package so we can close this out."`,
        "Say it, then stop. The first silence is the cheapest leverage in the call.",
      ],
    },
    {
      id: "anchor",
      heading: "State the anchor (once)",
      lines: [
        `"For this scope, the base I'm asking for is ${anchorText}."`,
        "Then say nothing. Do not justify it, do not soften it, and do not restate it later in the call — a number repeated is a number being negotiated with yourself.",
      ],
    },
    {
      id: "silence",
      heading: "Hold the pause",
      lines: [
        "Count to five in your head. Recruiters are trained to let silence do their work; the same tool is available to you.",
        "If they fill it with a question, answer the question and stop again.",
      ],
    },
    {
      id: "evidence",
      heading: "If asked why",
      lines:
        employerClaims.length > 0
          ? [
              "Answer on scope first, not on the company. If public filings come up, stick to what they literally say:",
              ...employerClaims.map((c) => `"${c.text}"`),
              "Then return to the role: \"My ask is about the scope of this job.\"",
            ]
          : [
              "Answer on scope: the responsibilities in the description, the first two quarters, and who judges delivery.",
              `Avoid characterising ${employer}. You are negotiating a role, not assessing a company.`,
            ],
    },
    {
      id: "concession",
      heading: "If they move partway",
      lines: [
        "Acknowledge the movement explicitly — it costs nothing and it makes the next step easier for them.",
        "Then name the single remaining gap, once, and ask what it would take to close it.",
      ],
    },
    {
      id: "close",
      heading: "Close",
      lines: [
        '"What are the next steps, and when should I expect to hear back?"',
        "Get a date. A conversation without a date is a conversation you will have again from the start.",
      ],
    },
  ];

  const anchoringGuidance = [
    "State your number first if the conversation is genuinely open; a first number sets the range both sides argue inside.",
    "If they have already made a written offer, that is the anchor — your job is to move it, not to pretend it does not exist.",
    "Give one precise figure, not a range. A range is heard as its bottom end.",
    "Never name a number you would not accept: every figure you say aloud becomes a ceiling.",
    "Anchor on the role's scope, not on your previous salary or on anyone else's offer.",
  ];

  return { sections, anchoringGuidance };
}

function buildClaims(
  input: ScriptInput,
  email: CounterEmail,
  phone: PhoneScript,
  numbers: readonly RenderedNumber[],
  employerClaims: readonly EmployerClaimRef[],
): readonly Claim[] {
  const passageIds = resolvePassageIds(input, employerClaims);
  const phoneText = phone.sections.flatMap((s) => [s.heading, ...s.lines]).join("\n");
  return [
    {
      id: "scripts:email",
      section: "script",
      text: `${email.subject}\n${email.body}`,
      materiality: "material",
      passageIds,
      quotes: [],
      numbers: numbers.filter((n) => email.body.includes(n.rendered)),
      provenance: "public_real",
    },
    {
      id: "scripts:phone",
      section: "script",
      text: phoneText,
      materiality: "material",
      passageIds,
      quotes: [],
      numbers: numbers.filter((n) => phoneText.includes(n.rendered)),
      provenance: "public_real",
    },
  ];
}

function resolvePassageIds(
  input: ScriptInput,
  employerClaims: readonly EmployerClaimRef[],
): readonly string[] {
  if (input.supportingPassageIds?.length) return input.supportingPassageIds;
  const byKey = new Map(input.findings.map((f) => [f.key, f]));
  return [...new Set(employerClaims.flatMap((c) => byKey.get(c.findingKey)?.passageIds ?? []))];
}

// ------------------------------------------------------------- verification

export type ScriptViolationKind =
  | "anchor_not_stated_once"
  | "unbacked_employer_claim"
  | "deadline_not_acknowledged"
  | "prohibited_phrase"
  | "legal_assertion"
  | "wrong_question_count"
  | "wrong_rebuttal_set";

export interface ScriptViolation {
  readonly kind: ScriptViolationKind;
  readonly detail: string;
}

/**
 * Structural verification of the rendered pack. These are properties of the
 * output, not of the templates, so a future template edit that breaks one of
 * them fails here rather than in front of a candidate on a phone call.
 */
export function verifyScriptPack(
  pack: ScriptPack,
  input: ScriptInput,
): readonly ScriptViolation[] {
  const violations: ScriptViolation[] = [];
  const phoneText = pack.phone.sections.flatMap((s) => [s.heading, ...s.lines]).join("\n");

  const emailAnchorCount = countOccurrences(pack.email.body, pack.anchorText);
  if (emailAnchorCount !== 1) {
    violations.push({
      kind: "anchor_not_stated_once",
      detail: `anchor ${pack.anchorText} appears ${emailAnchorCount} time(s) in the email; must be exactly 1`,
    });
  }
  const phoneAnchorCount = countOccurrences(phoneText, pack.anchorText);
  if (phoneAnchorCount !== 1) {
    violations.push({
      kind: "anchor_not_stated_once",
      detail: `anchor ${pack.anchorText} appears ${phoneAnchorCount} time(s) in the phone script; must be exactly 1`,
    });
  }

  const findingByKey = new Map(input.findings.map((f) => [f.key, f]));
  for (const claim of pack.employerClaims) {
    const finding = findingByKey.get(claim.findingKey);
    if (!finding) {
      violations.push({ kind: "unbacked_employer_claim", detail: `no finding ${claim.findingKey}` });
      continue;
    }
    if (finding.statement !== claim.text) {
      violations.push({
        kind: "unbacked_employer_claim",
        detail: `employer claim for ${claim.findingKey} is not a verbatim copy of the finding statement`,
      });
    }
    if (finding.passageIds.length === 0) {
      violations.push({
        kind: "unbacked_employer_claim",
        detail: `finding ${claim.findingKey} has no supporting passage`,
      });
    }
  }

  if (input.offer.deadlineAt && !pack.email.body.includes(input.offer.deadlineAt)) {
    violations.push({
      kind: "deadline_not_acknowledged",
      detail: `offer deadline ${input.offer.deadlineAt} is not acknowledged in the counter email`,
    });
  }

  const allText = [
    pack.email.subject,
    pack.email.body,
    phoneText,
    ...pack.phone.anchoringGuidance,
    ...pack.questions.flatMap((q) => [q.text, q.why]),
    ...pack.rebuttals.flatMap((r) => [r.read, r.response, r.followUp]),
  ].join("\n");
  const lower = allText.toLowerCase();
  for (const phrase of PROHIBITED_SCRIPT_PHRASES) {
    if (lower.includes(phrase)) {
      violations.push({ kind: "prohibited_phrase", detail: `contains prohibited phrase "${phrase}"` });
    }
  }
  for (const v of findProhibitedLegalLanguage(allText)) {
    violations.push({ kind: "legal_assertion", detail: `legal assertion "${v.term}": …${v.context}…` });
  }

  if (pack.questions.length !== 12) {
    violations.push({
      kind: "wrong_question_count",
      detail: `expected 12 questions, got ${pack.questions.length}`,
    });
  }
  const keys = pack.rebuttals.map((r) => r.key);
  if (keys.length !== DEFLECTION_KEYS.length || DEFLECTION_KEYS.some((k) => !keys.includes(k))) {
    violations.push({
      kind: "wrong_rebuttal_set",
      detail: `expected the 8 standard deflections, got ${keys.join(",")}`,
    });
  }

  return violations;
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const i = haystack.indexOf(needle, from);
    if (i < 0) return count;
    count += 1;
    from = i + needle.length;
  }
}

function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

export * from "./types";
export { buildQuestions, QUESTION_COUNT } from "./questions";
export { buildRebuttals, DEFLECTION_KEYS } from "./rebuttals";
