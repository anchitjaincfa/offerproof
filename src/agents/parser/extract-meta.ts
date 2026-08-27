/**
 * Employer, role, level, location, work mode, jurisdiction and dates.
 */

import type { ParsedOffer } from "@/contracts/offer";

import { dateNear, type DateMatch } from "./dates";
import type { Recorder } from "./record";
import { allCaptures, allLabels, contextAround, firstCapture, firstMatchOf } from "./scan";
import { squash, span, type Span } from "./text";
import { jurisdictionFor, STATE_PATTERN_SOURCE, toStateCode } from "./us-states";

const COMPANY_CORE =
  String.raw`[A-Z][A-Za-z0-9&.'’-]*(?:\s+(?:[A-Z][A-Za-z0-9&.'’-]*|of|and|the|de|la))*`;
const COMPANY_SUFFIX =
  String.raw`(?:,?\s+(?:Inc|LLC|L\.L\.C|Corp|Corporation|Ltd|Limited|Co|Company|PBC|P\.B\.C|plc|LP|LLP|Group|Holdings|Technologies|Technology|Labs|Laboratories|Systems|Software|Partners|Capital|Networks|Solutions)\.?)`;

interface Rule {
  readonly re: RegExp;
  readonly confidence: number;
}

const EMPLOYER_RULES: readonly Rule[] = [
  { re: new RegExp(String.raw`\bEmployer\s*:\s*([^\n]{2,80})`, "i"), confidence: 0.95 },
  {
    re: new RegExp(String.raw`\b(${COMPANY_CORE}${COMPANY_SUFFIX})\s+(?:is|are)\s+(?:pleased|delighted|excited|happy|thrilled)\s+to\s+(?:offer|extend)`, ""),
    confidence: 0.93,
  },
  {
    re: new RegExp(String.raw`\bon\s+behalf\s+of\s+(${COMPANY_CORE}${COMPANY_SUFFIX})`, ""),
    confidence: 0.9,
  },
  {
    re: new RegExp(String.raw`\byour\s+employment\s+with\s+(${COMPANY_CORE}${COMPANY_SUFFIX})`, ""),
    confidence: 0.88,
  },
  {
    re: new RegExp(String.raw`\bWelcome\s+to\s+(${COMPANY_CORE}${COMPANY_SUFFIX})`, ""),
    confidence: 0.82,
  },
  {
    // Letterhead: a company-suffixed name on one of the first lines.
    re: new RegExp(String.raw`^[ \t]*(${COMPANY_CORE}${COMPANY_SUFFIX})[ \t]*$`, "m"),
    confidence: 0.7,
  },
];

const ROLE_RULES: readonly Rule[] = [
  { re: /\b(?:Job\s+)?Title\s*:\s*([^\n]{2,70})/i, confidence: 0.95 },
  { re: /\b(?:Position|Role)\s*:\s*([^\n]{2,70})/i, confidence: 0.95 },
  { re: /\b(?:the\s+)?position\s+of\s+([^,.\n(;]{2,70})/i, confidence: 0.92 },
  { re: /\bemployment\s+(?:with\s+us\s+)?as\s+(?:our|a|an|the)?\s*([^,.\n(;]{2,70})/i, confidence: 0.88 },
  { re: /\bthe\s+role\s+of\s+([^,.\n(;]{2,70})/i, confidence: 0.9 },
  { re: /\bofferi?n?g?\s+you\s+the\s+role\s+of\s+([^,.\n(;]{2,70})/i, confidence: 0.9 },
  { re: /\bjoin(?:ing)?\s+(?:us|the\s+team)\s+as\s+(?:our|a|an|the)?\s*([^,.\n(;]{2,70})/i, confidence: 0.85 },
];

/** Trailing clauses that are not part of a job title. */
const ROLE_TRAILERS =
  /\s*(?:\bat\b|\bwith\b|\bin\s+(?:the|our)\b|\breporting\s+to\b|\bon\s+the\b|\bwithin\b|\bbased\b|\blocated\b|\(|,).*$/i;

const LEVEL_CODE_RULES: readonly Rule[] = [
  { re: /\b(?:Job\s+)?Level\s*:\s*([A-Za-z]{0,3}-?\d{1,2}|[A-Za-z ]{3,20})\s*(?:\n|$|,|;)/i, confidence: 0.95 },
  { re: /\b(?:at\s+|our\s+)?(?:internal\s+)?level\s+(?:will\s+be\s+|is\s+|of\s+|=\s*)?((?:L|E|T|P|M|IC|G|SDE)\s?-?\d{1,2})\b/i, confidence: 0.92 },
  { re: /\b((?:L|E|T|P|M|IC|G)-?\d{1,2})\b(?=[\s,.;)])/, confidence: 0.8 },
];

const SENIORITY_WORDS =
  /\b(Junior|Associate|Mid-?Level|Senior\s+Staff|Senior|Staff|Principal|Distinguished|Lead|Director|Vice\s+President|Manager|Head)\b/i;

const LOCATION_RULES: readonly Rule[] = [
  { re: /\b(?:Primary\s+)?(?:Work\s+)?Location\s*:\s*([^\n]{2,70})/i, confidence: 0.95 },
  { re: /\b(?:will\s+be\s+)?(?:based|located)\s+(?:in|at)\s+(?:our\s+)?([^\n.;,]{2,40}(?:,\s*[^\n.;,]{2,25})?)/i, confidence: 0.88 },
  { re: /\bin\s+our\s+([A-Z][A-Za-z .'-]{2,30})\s+office\b/, confidence: 0.85 },
  { re: /\b(?:office|site)\s+(?:in|at)\s+([A-Z][A-Za-z .'-]{2,30}(?:,\s*[A-Za-z .]{2,25})?)/, confidence: 0.8 },
  { re: /\byou\s+will\s+(?:work|be\s+working)\s+(?:out\s+of|from)\s+(?:our\s+)?([^\n.;,]{2,40}(?:,\s*[^\n.;,]{2,25})?)/i, confidence: 0.85 },
];

const CITY_STATE_RE = new RegExp(
  String.raw`\b([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3}),\s*(${STATE_PATTERN_SOURCE})\b`,
  "g",
);

const GOVERNING_LAW_RE = new RegExp(
  String.raw`\blaws\s+of\s+the\s+(?:State|Commonwealth)\s+of\s+(${STATE_PATTERN_SOURCE})\b`,
  "i",
);

const START_DATE_LABELS: readonly RegExp[] = [
  /\b(?:anticipated\s+|expected\s+|target(?:ed)?\s+|projected\s+)?start(?:ing)?\s+date\s*(?:is|will\s+be|of|:)?/gi,
  /\bcommencement\s+date\s*(?:is|will\s+be|of|:)?/gi,
  /\bfirst\s+day\s+of\s+(?:your\s+)?employment\s*(?:is|will\s+be|:)?/gi,
  /\byour\s+employment\s+(?:will|shall|is\s+expected\s+to)\s+(?:begin|commence|start)\s*(?:on)?/gi,
  /\bwe\s+(?:would\s+like\s+you\s+to|expect\s+you\s+to|ask\s+that\s+you)\s+(?:begin|start)\s*(?:on|work\s+on)?/gi,
];

const DEADLINE_LABELS: readonly RegExp[] = [
  /\bthis\s+offer\s+(?:will\s+)?(?:expires?|is\s+valid|remains?\s+open|shall\s+expire)\s*(?:on|until|through)?/gi,
  /\boffer\s+expir(?:es|ation)\s*(?:date)?\s*(?:on|:)?/gi,
  /\b(?:please\s+)?respond\s+(?:to\s+(?:us|this)\s+)?(?:by|no\s+later\s+than)/gi,
  /\b(?:sign(?:ed)?\s+and\s+return|accept(?:ed)?|returned|executed)\s*(?:this\s+(?:letter|offer)\s*)?(?:by|no\s+later\s+than|before|prior\s+to)/gi,
  /\bmust\s+be\s+(?:signed|accepted|returned|received)\s*(?:by|no\s+later\s+than|before)/gi,
  /\bwithdrawn\s+if\s+not\s+(?:accepted|signed|returned)\s*(?:by|before)?/gi,
  /\b(?:valid|open)\s+(?:until|through)/gi,
  // Lookahead, not consumption: the relative phrase itself must fall inside the
  // value window so that "respond within ten business days" is reported as a
  // deadline we could not compute, rather than as no deadline at all.
  /\b(?:must\s+|please\s+)?respond\s+(?=within\b|no\s+later\b|by\b)/gi,
  /\baccept(?:ance\s+of)?\s+(?:this\s+offer\s+)?(?=within\b|by\b)/gi,
];

const REMOTE_RE = /\b(?:fully\s+remote|remote(?:ly)?\b|work\s+from\s+home|distributed\s+team)\b/i;
const HYBRID_RE = /\bhybrid\b|\b(?:one|two|three|four|1|2|3|4)\s+days?\s+per\s+week\s+(?:in|at)\s+(?:the\s+)?office\b|\b(?:in|at)\s+(?:the\s+)?office\s+(?:one|two|three|four|1|2|3|4)\s+days?\b/i;
const ONSITE_RE = /\bon-?site\b|\bin-?office\b|\bfive\s+days\s+(?:a|per)\s+week\b|\bfull-?time\s+in\s+(?:the\s+)?office\b/i;
const WORK_MODE_LABEL = /\bWork\s+(?:Mode|Arrangement|Location\s+Type)\s*:\s*([^\n]{2,40})/i;

export interface MetaResult {
  readonly employerName: string;
  readonly roleTitle: string;
  readonly level: string | null;
  readonly locationLabel: string | null;
  readonly workMode: ParsedOffer["workMode"];
  readonly startDate: string | null;
  readonly deadlineAt: string | null;
  readonly jurisdiction: string | null;
  readonly stateCode: string | null;
}

export function extractMeta(
  text: string,
  rec: Recorder,
  dates: readonly DateMatch[],
  unresolvableDates: readonly DateMatch[],
  hints: Readonly<Record<string, string | undefined>>,
): MetaResult {
  const employerName = extractEmployer(text, rec, hints.employerName);
  const roleTitle = extractRole(text, rec, hints.roleTitle);
  const level = extractLevel(text, rec, roleTitle, hints.level);
  const location = extractLocation(text, rec, hints.locationLabel);
  const workMode = extractWorkMode(text, rec);
  const startDate = extractDateField(text, rec, dates, unresolvableDates, START_DATE_LABELS, "startDate");
  const deadlineAt = extractDateField(text, rec, dates, unresolvableDates, DEADLINE_LABELS, "deadlineAt");
  const stateCode = extractStateCode(text, rec, location.label, location.span);

  return {
    employerName,
    roleTitle,
    level,
    locationLabel: location.label,
    workMode,
    startDate,
    deadlineAt,
    jurisdiction: stateCode === null ? null : jurisdictionFor(stateCode),
    stateCode,
  };
}

function extractEmployer(text: string, rec: Recorder, hint: string | undefined): string {
  if (hint !== undefined && hint.trim() !== "") {
    rec.hintField("employerName", hint.trim());
    return hint.trim();
  }
  const best = bestRule(text, EMPLOYER_RULES, cleanCompany);
  if (best === null) {
    // ParsedOffer.employerName is not nullable, so "" is the explicit
    // not-extracted sentinel; the field records the null honestly.
    rec.ambiguous("employerName", "No employer name could be identified in the document.", null);
    return "";
  }
  rec.field("employerName", best.value, best.confidence, best.span, "employer name");
  return best.value;
}

function extractRole(text: string, rec: Recorder, hint: string | undefined): string {
  if (hint !== undefined && hint.trim() !== "") {
    rec.hintField("roleTitle", hint.trim());
    return hint.trim();
  }
  const best = bestRule(text, ROLE_RULES, cleanRole);
  if (best === null) {
    rec.ambiguous("roleTitle", "No role title could be identified in the document.", null);
    return "";
  }
  rec.field("roleTitle", best.value, best.confidence, best.span, "role title");
  return best.value;
}

function extractLevel(text: string, rec: Recorder, roleTitle: string, hint: string | undefined): string | null {
  if (hint !== undefined && hint.trim() !== "") {
    rec.hintField("level", hint.trim());
    return hint.trim();
  }

  const codes = new Map<string, { value: string; span: Span; confidence: number }>();
  for (const rule of LEVEL_CODE_RULES) {
    for (const hit of allCaptures(text, rule.re)) {
      const normalized = squash(hit.value).replace(/\s+/g, "").toUpperCase();
      if (normalized === "" || normalized.length > 20) continue;
      if (!codes.has(normalized)) {
        codes.set(normalized, { value: squash(hit.value), span: hit.span, confidence: rule.confidence });
      }
    }
    if (codes.size > 0) break;
  }

  if (codes.size > 1) {
    const first = [...codes.values()][0];
    rec.ambiguous(
      "level",
      `The letter states more than one level (${[...codes.keys()].join(", ")}); no single value can be attributed.`,
      first.span,
      "level",
    );
    return null;
  }

  if (codes.size === 1) {
    const only = [...codes.values()][0];
    rec.field("level", only.value, only.confidence, only.span, "level");
    return only.value;
  }

  // Fall back to a seniority word, but ONLY from the candidate's own title. An
  // offer letter is full of other people's seniority - "reporting to the Regional
  // Vice President" - and scanning the whole document reads the manager's title
  // as the candidate's level.
  const seniority = SENIORITY_WORDS.exec(roleTitle);
  if (seniority !== null) {
    const value = squash(seniority[1]);
    const idx = text.indexOf(seniority[0]);
    rec.field("level", value, 0.6, idx >= 0 ? span(idx, idx + seniority[0].length) : null, "level");
    return value;
  }

  rec.defaultField("level", null);
  return null;
}

function extractLocation(
  text: string,
  rec: Recorder,
  hint: string | undefined,
): { label: string | null; span: Span | null } {
  if (hint !== undefined && hint.trim() !== "") {
    rec.hintField("locationLabel", hint.trim());
    return { label: hint.trim(), span: null };
  }

  const best = bestRule(text, LOCATION_RULES, cleanLocation);
  if (best !== null) {
    rec.field("locationLabel", best.value, best.confidence, best.span, "location");
    return { label: best.value, span: best.span };
  }

  const cityState = firstCapture(text, CITY_STATE_RE, 0);
  if (cityState !== null) {
    const value = squash(cityState.value);
    rec.field("locationLabel", value, 0.72, cityState.span, "location");
    return { label: value, span: cityState.span };
  }

  rec.defaultField("locationLabel", null);
  return { label: null, span: null };
}

function extractWorkMode(text: string, rec: Recorder): ParsedOffer["workMode"] {
  const labelled = firstCapture(text, WORK_MODE_LABEL);
  if (labelled !== null) {
    const v = labelled.value.toLowerCase();
    const mode = HYBRID_RE.test(v) ? "hybrid" : REMOTE_RE.test(v) ? "remote" : ONSITE_RE.test(v) ? "onsite" : null;
    if (mode !== null) {
      rec.field("workMode", mode, 0.95, labelled.span, "work mode");
      return mode;
    }
  }

  // Hybrid is checked first: a letter that mentions both remote days and office
  // days describes a hybrid arrangement, not a remote one.
  const hybrid = firstMatchOf(text, [HYBRID_RE]);
  if (hybrid !== null) {
    rec.field("workMode", "hybrid", 0.85, hybrid.span, "work mode");
    return "hybrid";
  }
  const remote = firstMatchOf(text, [REMOTE_RE]);
  if (remote !== null) {
    rec.field("workMode", "remote", 0.85, remote.span, "work mode");
    return "remote";
  }
  const onsite = firstMatchOf(text, [ONSITE_RE]);
  if (onsite !== null) {
    rec.field("workMode", "onsite", 0.8, onsite.span, "work mode");
    return "onsite";
  }

  rec.defaultField("workMode", "unknown");
  return "unknown";
}

function extractStateCode(
  text: string,
  rec: Recorder,
  locationLabel: string | null,
  locationSpan: Span | null,
): string | null {
  if (locationLabel !== null) {
    const m = new RegExp(String.raw`(?:^|,\s*)(${STATE_PATTERN_SOURCE})\s*(?:\d{5})?$`, "i").exec(
      locationLabel.trim(),
    );
    const code = m === null ? null : toStateCode(m[1]);
    if (code !== null) {
      // Cite the span the location was READ from, not the first textual match:
      // a letterhead address and the stated work location are different claims,
      // and quoting the wrong one makes the provenance trail misleading.
      const cited = locationSpan ?? fallbackSpan(text, locationLabel);
      rec.field("jurisdiction", jurisdictionFor(code), 0.85, cited, "jurisdiction");
      return code;
    }
  }

  const law = firstCapture(text, GOVERNING_LAW_RE);
  if (law !== null) {
    const code = toStateCode(law.value);
    if (code !== null) {
      // Governing law is a weaker signal for a WAGE benchmark than the work
      // location: the two differ routinely for remote employees.
      rec.field("jurisdiction", jurisdictionFor(code), 0.6, law.span, "governing law");
      return code;
    }
  }

  rec.defaultField("jurisdiction", null);
  return null;
}

function extractDateField(
  text: string,
  rec: Recorder,
  dates: readonly DateMatch[],
  unresolvable: readonly DateMatch[],
  labels: readonly RegExp[],
  path: "startDate" | "deadlineAt",
): string | null {
  const hits = allLabels(text, labels, 150);
  for (const hit of hits) {
    const found = dateNear(text, hit.window.start, hit.window.end, dates, unresolvable);
    if (found === null) continue;
    if (found.iso === null) {
      rec.ambiguous(path, `${found.caveat ?? "Date could not be resolved."} Stated as "${squash(found.raw)}".`, found.span, path);
      return null;
    }
    rec.field(path, found.iso, found.confidence, found.span, path);
    return found.iso;
  }
  rec.defaultField(path, null);
  return null;
}

function fallbackSpan(text: string, value: string): Span | null {
  const idx = text.indexOf(value);
  return idx < 0 ? null : span(idx, idx + value.length);
}

interface RuleHit {
  readonly value: string;
  readonly span: Span;
  readonly confidence: number;
}

function bestRule(
  text: string,
  rules: readonly Rule[],
  clean: (raw: string) => string | null,
): RuleHit | null {
  for (const rule of rules) {
    const hit = firstCapture(text, rule.re);
    if (hit === null) continue;
    const cleaned = clean(hit.value);
    if (cleaned === null || cleaned === "") continue;
    return { value: cleaned, span: hit.span, confidence: rule.confidence };
  }
  return null;
}

function cleanCompany(raw: string): string | null {
  const v = squash(raw).replace(/[,;:]+$/, "");
  if (v.length < 2 || v.length > 80) return null;
  if (/^(the|our|this|your|dear)\b/i.test(v)) return null;
  return v;
}

function cleanRole(raw: string): string | null {
  let v = squash(raw).replace(ROLE_TRAILERS, "");
  v = v.replace(/[,;:.]+$/, "").trim();
  if (v.length < 2 || v.length > 70) return null;
  if (/^(a|an|the|our|your|us)$/i.test(v)) return null;
  return v;
}

function cleanLocation(raw: string): string | null {
  const v = squash(raw).replace(/[,;:.]+$/, "");
  if (v.length < 2 || v.length > 70) return null;
  if (/^(the|our|a|an)$/i.test(v)) return null;
  return v;
}

/** Whether a keyword appears near an offset - used by clause detection. */
export function nearby(text: string, index: number, re: RegExp): boolean {
  return re.test(contextAround(text, index, 200, 240));
}
