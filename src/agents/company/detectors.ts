import type { FindingKind, Severity } from "@/contracts/evidence";
import type { ExtractionRule } from "@/research/edgar/extract";

export interface Detector {
  readonly id: string;
  readonly kind: FindingKind;
  readonly severity: Severity;
  readonly materiality: "material" | "contextual";
  /** Forms this detector is meaningful on. Empty = any form. */
  readonly forms: readonly string[];
  /** 8-K item the signal lives under, when the form is an 8-K. */
  readonly item?: string;
  readonly rule: ExtractionRule;
  readonly baseConfidence: number;
  /** A FACT template. `{form}`, `{filed}`, `{accession}` are substituted. */
  readonly statementTemplate: string;
  readonly title: string;
}

/**
 * Every detector is a plain regular expression over the frozen snapshot text.
 * There is no model in this path: with no API key configured, the company
 * agent still produces its full output. That is the whole design — SEC EDGAR
 * needs no key, and neither does pattern matching.
 */
export const DETECTORS: readonly Detector[] = [
  {
    id: "item_502_departure",
    kind: "leadership_change",
    severity: "medium",
    materiality: "material",
    forms: ["8-K"],
    item: "5.02",
    baseConfidence: 0.9,
    title: "Officer departure disclosed under Item 5.02",
    statementTemplate:
      "A departure of a named executive officer was disclosed under Item 5.02 of the {form} filed {filed} (accession {accession}).",
    rule: {
      id: "item_502_departure",
      item: "5.02",
      maxMatches: 4,
      pattern:
        /\b(?:resigned|resignation|will separate from|separate from|stepped down|step down|will depart|departure|retire[sd]?|retirement|was terminated|ceased to serve|no longer serve)\b/gi,
    },
  },
  {
    id: "item_502_appointment",
    kind: "leadership_change",
    severity: "low",
    materiality: "contextual",
    forms: ["8-K"],
    item: "5.02",
    baseConfidence: 0.8,
    title: "Officer appointment disclosed under Item 5.02",
    statementTemplate:
      "An appointment to a named executive officer role was disclosed under Item 5.02 of the {form} filed {filed} (accession {accession}).",
    rule: {
      id: "item_502_appointment",
      item: "5.02",
      maxMatches: 4,
      pattern:
        /\b(?:was appointed|has been appointed|assumed the role|will assume the role|elected as|named as|will serve as|appointed as)\b/gi,
    },
  },
  {
    id: "restructuring_charge",
    kind: "restructuring_charge",
    severity: "medium",
    materiality: "material",
    forms: ["10-Q", "10-K", "8-K"],
    baseConfidence: 0.85,
    title: "Restructuring charges disclosed",
    statementTemplate:
      "Restructuring charges were disclosed in the {form} filed {filed} (accession {accession}).",
    rule: {
      id: "restructuring_charge",
      maxMatches: 3,
      pattern: /\b(?:restructuring (?:charges?|plan|activities|expenses?)|total restructuring and other charges)\b/gi,
    },
  },
  {
    id: "impairment_charge",
    kind: "restructuring_charge",
    severity: "medium",
    materiality: "material",
    forms: ["10-Q", "10-K"],
    baseConfidence: 0.8,
    title: "Impairment charges disclosed",
    statementTemplate:
      "Impairment charges were disclosed in the {form} filed {filed} (accession {accession}).",
    rule: {
      id: "impairment_charge",
      maxMatches: 3,
      pattern: /\b(?:goodwill impairment|asset impairment charges?|impairment charges? of)\b/gi,
    },
  },
  {
    id: "workforce_reduction",
    kind: "layoff_event",
    severity: "high",
    materiality: "material",
    forms: ["8-K", "10-Q", "10-K"],
    item: "2.05",
    baseConfidence: 0.9,
    title: "Workforce reduction disclosed",
    statementTemplate:
      "A workforce reduction was disclosed in the {form} filed {filed} (accession {accession}).",
    rule: {
      id: "workforce_reduction",
      maxMatches: 4,
      pattern:
        /\b(?:workforce reduction|reduction in force|reduce(?:d|s)? (?:its |our )?(?:global )?(?:workforce|headcount)|position eliminations|headcount reduction|involuntary separations?)\b/gi,
    },
  },
  {
    id: "severance_accrual",
    kind: "restructuring_charge",
    severity: "low",
    materiality: "contextual",
    forms: ["10-Q", "10-K", "8-K"],
    baseConfidence: 0.75,
    title: "Employee severance charges disclosed",
    statementTemplate:
      "Employee severance and benefit charges were disclosed in the {form} filed {filed} (accession {accession}).",
    rule: {
      id: "severance_accrual",
      maxMatches: 3,
      pattern: /\b(?:employee severance and benefit(?:s)? (?:arrangements|charges)|severance (?:charges|costs|payments) (?:of|to))\b/gi,
    },
  },
  {
    id: "going_concern",
    kind: "going_concern",
    severity: "critical",
    materiality: "material",
    forms: ["10-K", "10-Q"],
    baseConfidence: 0.95,
    title: "Going-concern doubt disclosed",
    statementTemplate:
      "Substantial doubt about the ability to continue as a going concern was disclosed in the {form} filed {filed} (accession {accession}).",
    rule: {
      id: "going_concern",
      maxMatches: 2,
      pattern:
        /substantial doubt (?:about|as to|regarding)[^.\n]{0,80}ability to continue as a going concern/gi,
    },
  },
];

export function detectorsForForm(form: string): readonly Detector[] {
  const f = form.toUpperCase();
  return DETECTORS.filter((d) => d.forms.length === 0 || d.forms.includes(f));
}

export function renderStatement(
  template: string,
  vars: { form: string; filed: string; accession: string },
): string {
  return template
    .replace("{form}", vars.form)
    .replace("{filed}", vars.filed)
    .replace("{accession}", vars.accession);
}
