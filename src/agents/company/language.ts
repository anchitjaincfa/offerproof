/**
 * FINDINGS STATE FACTS, NEVER CONCLUSIONS.
 *
 * "Restructuring charge of $X disclosed in the Q2 10-Q filed 2026-05-04" is a
 * finding. "This company is unstable" is an opinion wearing a citation. The
 * second one is what gets a negotiation-advice product sued, and it is also
 * simply not something a regex over a filing is entitled to conclude.
 *
 * `CONCLUSORY_TERMS` is enforced by a lint-style unit test over every finding
 * the agent can emit, not merely documented here.
 */
export const CONCLUSORY_TERMS: readonly string[] = [
  "unstable",
  "struggling",
  "in trouble",
  "risky company",
  "dying",
  "failing company",
  "on the brink",
  "death spiral",
  "poorly managed",
  "mismanaged",
  "bad sign",
  "red flag",
  "worrying",
  "worrisome",
  "concerning",
  "alarming",
  "troubled",
  "shaky",
  "distressed",
  "you should avoid",
  "do not take this offer",
  "don't take this offer",
  "walk away",
  "likely to lay you off",
  "will probably",
  "insolvent",
  "about to collapse",
  "collapsing",
  "we think",
  "we believe",
  "in our view",
  "suggests that the company",
  "indicates instability",
];

/**
 * Legal characterisations we must never assert. The product reviews an offer;
 * it does not opine on whether anything is lawful.
 */
export const PROHIBITED_LEGAL_TERMS: readonly string[] = [
  "is illegal",
  "unlawful",
  "violates the law",
  "violates federal",
  "violates state",
  "in violation of",
  "breach of contract",
  "unenforceable",
  "void as a matter of law",
  "you have a claim",
  "you can sue",
  "grounds to sue",
  "wrongful termination",
  "discriminatory",
  "you are legally entitled",
  "legally entitled to",
  "constitutes retaliation",
  "this is our legal advice",
  "as your attorney",
];

export interface LanguageViolation {
  readonly term: string;
  readonly index: number;
  readonly context: string;
}

function scan(text: string, terms: readonly string[]): LanguageViolation[] {
  const hay = text.toLowerCase();
  const out: LanguageViolation[] = [];
  for (const term of terms) {
    let from = 0;
    for (;;) {
      const i = hay.indexOf(term, from);
      if (i < 0) break;
      out.push({
        term,
        index: i,
        context: text.slice(Math.max(0, i - 40), Math.min(text.length, i + term.length + 40)),
      });
      from = i + term.length;
    }
  }
  return out;
}

export function findConclusoryLanguage(text: string): readonly LanguageViolation[] {
  return scan(text, CONCLUSORY_TERMS);
}

export function findProhibitedLegalLanguage(text: string): readonly LanguageViolation[] {
  return scan(text, PROHIBITED_LEGAL_TERMS);
}
