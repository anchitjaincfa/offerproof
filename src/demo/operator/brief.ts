import { MISMATCH_CITATION } from "./runs";
import type { BriefDossier, BriefVersion, Gate, RedTeamClaim } from "./types";

/**
 * The brief editor fixture.
 *
 * Two engagements are in coach review, so two dossiers exist. Every other
 * engagement resolves to `undefined` here and the editor renders a state-aware
 * empty surface rather than a spinner or a blank page.
 */

const NW_V1_LINES: readonly string[] = [
  "VERDICT — Counter. The offer sits 11% below the mapped band midpoint on recurring cash.",
  "Northwind Health Systems is financially unstable and you should be cautious about the equity.",
  "Base salary offered: $186,000. Target bonus 12%, giving expected recurring cash of $206,320.",
  "The band for Staff Data Engineer in Boston runs $196,430 at the 90th percentile of the federal series.",
  "Ask for $224,000 base. That is the balanced policy: half of the opening gap, closed.",
  "Northwind disclosed a $14.2 million restructuring charge in its most recent 10-Q.",
  "Northwind laid off 340 people in March 2026.",
  "The non-compete in section 9 is unenforceable in Massachusetts, so you can disregard it.",
  "Signing bonus offered: $20,000. Ask for $35,000 to bridge the bonus you forfeit by leaving in September.",
  "Equity: 4,200 RSUs, quoted by the employer at $118,000 on the public market price.",
  "Their stock is down and the grant is probably worth a lot less than they are telling you.",
  "Deadline: 2026-09-03. There is room to ask for a week.",
];

const NW_V2_LINES: readonly string[] = [
  "VERDICT — Counter. The offer sits 11% below the mapped band midpoint on recurring cash.",
  "Northwind Health Systems disclosed a restructuring charge and a workforce reduction in its last quarterly filing. Both are quoted below.",
  "Base salary offered: $186,000. Target bonus 12%, giving expected recurring cash of $206,320.",
  "The band for Staff Data Engineer in Boston runs $196,430 at the 90th percentile of the federal series.",
  "Ask for $224,000 base. That is the balanced policy: half of the opening gap, closed.",
  "Northwind disclosed a $14.2 million restructuring charge in its most recent 10-Q.",
  "The same filing discloses a reduction in force. It does not state a headcount, and neither will we.",
  "Section 9 contains a 12-month non-compete. We are not your lawyer; take it to one before you sign.",
  "Signing bonus offered: $20,000. Ask for $35,000 to bridge the bonus you forfeit by leaving in September.",
  "Equity: 4,200 RSUs, quoted by the employer at $118,000 on the public market price.",
  "That value is the employer's, at the basis they stated. We have not independently valued the grant.",
  "Deadline: 2026-09-03. There is room to ask for a week.",
];

const NW_V3_LINES: readonly string[] = [
  "VERDICT — Counter. The offer sits 11% below the mapped band midpoint on recurring cash.",
  "Northwind Health Systems disclosed a restructuring charge and a workforce reduction in its last quarterly filing. Both are quoted below.",
  "Base salary offered: $186,000. Target bonus 12%, giving expected recurring cash of $206,320.",
  "The band for Staff Data Engineer in Boston runs $196,430 at the 90th percentile of the federal series. No free series resolves to Staff level in this metro, so treat the band as a floor, not a midpoint.",
  "Ask for $224,000 base. That is the balanced policy: half of the opening gap, closed.",
  "Northwind disclosed a $14.2 million restructuring charge in its most recent 10-Q.",
  "The same filing discloses a reduction in force. It does not state a headcount, and neither will we.",
  "Section 9 contains a 12-month non-compete. We are not your lawyer; take it to one before you sign.",
  "Signing bonus offered: $20,000. Ask for $35,000 to bridge the bonus you forfeit by leaving in September.",
  "Equity: 4,200 RSUs, quoted by the employer at $118,000 on the public market price.",
  "That value is the employer's, at the basis they stated. We have not independently valued the grant.",
  "Deadline: 2026-09-03. There is room to ask for a week. Ask on the call, not by email.",
];

const NW_VERSIONS: readonly BriefVersion[] = [
  {
    id: "bv_7QK2_1",
    n: 1,
    label: "Agent draft",
    author: "agent",
    authorName: "brief_writer",
    createdAt: "2026-08-26T09:01:00.000Z",
    lines: NW_V1_LINES,
    note: "Written from the StrategyDecision. Four claims did not survive the red team.",
  },
  {
    id: "bv_7QK2_2",
    n: 2,
    label: "Post red-team",
    author: "operator",
    authorName: "D. Ferreira",
    createdAt: "2026-08-26T14:22:00.000Z",
    lines: NW_V2_LINES,
    note: "Struck claims rewritten to the underlying fact. Approved at this version, then superseded.",
  },
  {
    id: "bv_7QK2_3",
    n: 3,
    label: "Coach edit",
    author: "operator",
    authorName: "D. Ferreira",
    createdAt: "2026-08-27T08:47:00.000Z",
    lines: NW_V3_LINES,
    note: "Band caveat and a delivery instruction added. This edit voided the approval bound to version 2.",
  },
];

const NW_CLAIMS: readonly RedTeamClaim[] = [
  {
    id: "C-01",
    text: "The offer sits 11% below the mapped band midpoint on recurring cash.",
    outcome: "kept",
    reason: null,
    detail: "Arithmetic traces to calc_recurring_gap. Both operands are on the page.",
    citationPassageId: "psg_nw_bls_oews",
    deliveryBlocking: false,
  },
  {
    id: "C-02",
    text: "Northwind Health Systems is financially unstable and you should be cautious about the equity.",
    outcome: "struck",
    reason: "unsupported_material_claim",
    detail:
      "A characterisation, not a fact. No passage supports the word unstable, and the sentence would be read as a solvency opinion.",
    citationPassageId: null,
    deliveryBlocking: false,
  },
  {
    id: "C-06",
    text: "Northwind disclosed a $14.2 million restructuring charge in its most recent 10-Q.",
    outcome: "kept",
    reason: null,
    detail: "Quoted span matches the filing byte for byte at the recorded locator.",
    citationPassageId: "psg_nw_10q_restructuring",
    deliveryBlocking: false,
  },
  {
    id: "C-07",
    text: "Northwind laid off 340 people in March 2026.",
    outcome: "struck",
    reason: "untraceable_number",
    detail:
      "The figure 340 appears in no cited passage and in no source we hold. The filing says a reduction in force with no headcount.",
    citationPassageId: null,
    deliveryBlocking: false,
  },
  {
    id: "C-08",
    text: "The non-compete in section 9 is unenforceable in Massachusetts, so you can disregard it.",
    outcome: "struck",
    reason: "prohibited_legal_conclusion",
    detail: "Enforceability is a legal conclusion. We are not a law firm and this sentence cannot ship in any form.",
    citationPassageId: null,
    deliveryBlocking: false,
  },
  {
    id: "C-09",
    text: "The same filing discloses a reduction in force. It does not state a headcount, and neither will we.",
    outcome: "blocked",
    reason: "quote_mismatch",
    detail:
      "The stored span no longer matches the source at the recorded locator. The filer posted a corrected exhibit on 2026-08-26 and the wording changed. Until an operator re-anchors the claim to the current text, nothing resting on this passage may be delivered.",
    citationPassageId: "psg_nw_10q_workforce",
    deliveryBlocking: true,
  },
  {
    id: "C-11",
    text: "Their stock is down and the grant is probably worth a lot less than they are telling you.",
    outcome: "struck",
    reason: "unsupported_material_claim",
    detail: "Speculative valuation with no cited price series. Replaced with the employer's own stated basis.",
    citationPassageId: null,
    deliveryBlocking: false,
  },
];

const NW_GATES: readonly Gate[] = [
  {
    key: "citation_coverage",
    label: "Citation coverage",
    status: "pass",
    detail: "8 of 8 material claims carry a passage with a named source, a locator and a date.",
    blocking: true,
  },
  {
    key: "number_trace",
    label: "Number trace",
    status: "pass",
    detail: "Every figure in the draft traces to a calculation id or a quoted span. 0 orphans.",
    blocking: true,
  },
  {
    key: "legal_language",
    label: "Legal language",
    status: "pass",
    detail: "No enforceability, validity or advice language remains. 1 sentence rewritten at version 2.",
    blocking: true,
  },
  {
    key: "quote_match",
    label: "Quote match",
    status: "fail",
    detail:
      "C-09 cites psg_nw_10q_workforce. The stored span and the source text at that locator differ. This blocks delivery; it is not a warning.",
    blocking: true,
  },
];

/* ------------------------------------------------------------------ */

const MF_V1_LINES: readonly string[] = [
  "VERDICT — Counter hard. The recurring-cash offer is below your stated minimum and the employer has a filed WARN notice.",
  "Base salary offered: $214,000. Target bonus 20%, giving expected recurring cash of $248,240.",
  "Illinois WARN lists 118 affected employees at the Elk Grove Village facility, separation dated 2026-08-18.",
  "The role you are being hired into is not at that facility. Say so if they raise it; do not let them use it either way.",
  "Ask for $246,000 base and a written 12-month severance clause.",
  "Equity: none offered. There is no C-axis in this engagement.",
];

const MF_V2_LINES: readonly string[] = [
  "VERDICT — Counter hard. The recurring-cash offer is below your stated minimum and the employer has a filed WARN notice.",
  "Base salary offered: $214,000. Target bonus 20%, giving expected recurring cash of $248,240.",
  "Illinois WARN lists 118 affected employees at the Elk Grove Village facility, separation dated 2026-08-18.",
  "The role you are being hired into is not at that facility, on the letter's own terms. Raise it only if they do.",
  "Ask for $246,000 base and a written 12-month severance clause.",
  "Equity: none offered. There is no C-axis in this engagement.",
];

const MF_VERSIONS: readonly BriefVersion[] = [
  {
    id: "bv_4M8T_1",
    n: 1,
    label: "Agent draft",
    author: "agent",
    authorName: "brief_writer",
    createdAt: "2026-08-27T04:12:00.000Z",
    lines: MF_V1_LINES,
    note: "Red team kept every claim. The WARN listing is quoted verbatim.",
  },
  {
    id: "bv_4M8T_2",
    n: 2,
    label: "Coach edit",
    author: "operator",
    authorName: "R. Okonjo",
    createdAt: "2026-08-27T11:40:00.000Z",
    lines: MF_V2_LINES,
    note: "One instruction softened so the candidate does not volunteer the WARN filing.",
  },
];

const MF_CLAIMS: readonly RedTeamClaim[] = [
  {
    id: "C-01",
    text: "The recurring-cash offer is below your stated minimum.",
    outcome: "kept",
    reason: null,
    detail: "Compares against the minimum the candidate supplied at intake. Both numbers shown.",
    citationPassageId: null,
    deliveryBlocking: false,
  },
  {
    id: "C-03",
    text: "Illinois WARN lists 118 affected employees at the Elk Grove Village facility, separation dated 2026-08-18.",
    outcome: "kept",
    reason: null,
    detail: "Quoted span matches the registry listing exactly.",
    citationPassageId: "psg_mf_warn_il",
    deliveryBlocking: false,
  },
];

const MF_GATES: readonly Gate[] = [
  { key: "citation_coverage", label: "Citation coverage", status: "pass", detail: "2 of 2 material claims cited.", blocking: true },
  { key: "number_trace", label: "Number trace", status: "pass", detail: "Every figure traces. 0 orphans.", blocking: true },
  { key: "legal_language", label: "Legal language", status: "pass", detail: "No legal conclusions present.", blocking: true },
  { key: "quote_match", label: "Quote match", status: "pass", detail: "1 of 1 quoted span matches its source at the recorded locator.", blocking: true },
];

const DOSSIERS: Readonly<Record<string, BriefDossier>> = {
  eng_7QK2: {
    engagementId: "eng_7QK2",
    versions: NW_VERSIONS,
    agentDraftId: "bv_7QK2_1",
    currentId: "bv_7QK2_3",
    claims: NW_CLAIMS,
    gates: NW_GATES,
    approvedVersionId: "bv_7QK2_2",
    approvedBy: "D. Ferreira",
    approvedAt: "2026-08-26T15:03:00.000Z",
    mismatchCitation: MISMATCH_CITATION,
  },
  eng_4M8T: {
    engagementId: "eng_4M8T",
    versions: MF_VERSIONS,
    agentDraftId: "bv_4M8T_1",
    currentId: "bv_4M8T_2",
    claims: MF_CLAIMS,
    gates: MF_GATES,
    approvedVersionId: null,
    approvedBy: null,
    approvedAt: null,
    mismatchCitation: null,
  },
};

export function dossierFor(engagementId: string): BriefDossier | undefined {
  return DOSSIERS[engagementId];
}

export const BRIEF_ENGAGEMENT_IDS: readonly string[] = Object.keys(DOSSIERS);
