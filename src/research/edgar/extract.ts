import type { Passage } from "@/contracts/evidence";
import type { SourceSnapshot } from "@/evidence/snapshot";
import { passageFromSpan } from "@/evidence/snapshot";
import { sentenceSpan } from "./text";
import type { EdgarFiling } from "./types";

/**
 * STEP TWO: extraction. A PURE function of a frozen snapshot — no network, no
 * clock. Two agents handed the same snapshot get byte-identical passages.
 */
export interface ExtractionRule {
  readonly id: string;
  readonly pattern: RegExp;
  /** Optional 8-K item this rule is scoped to. */
  readonly item?: string;
  readonly maxMatches?: number;
}

export interface ExtractedMatch {
  readonly ruleId: string;
  readonly passage: Passage;
  readonly matchedText: string;
}

function passageId(snapshot: SourceSnapshot, start: number, end: number): string {
  return `${snapshot.key}#${start}-${end}`;
}

export function extractPassages(
  snapshot: SourceSnapshot,
  rules: readonly ExtractionRule[],
  filing?: EdgarFiling,
): readonly ExtractedMatch[] {
  const out: ExtractedMatch[] = [];
  const seen = new Set<string>();

  for (const rule of rules) {
    const re = new RegExp(rule.pattern.source, ensureGlobal(rule.pattern.flags));
    let count = 0;
    const max = rule.maxMatches ?? 3;
    for (const m of snapshot.content.matchAll(re)) {
      if (count >= max) break;
      const start = m.index ?? 0;
      const span = sentenceSpan(snapshot.content, start, start + m[0].length);
      const id = passageId(snapshot, span.start, span.end);
      if (seen.has(`${rule.id}:${id}`)) continue;
      seen.add(`${rule.id}:${id}`);
      out.push({
        ruleId: rule.id,
        matchedText: m[0],
        passage: passageFromSpan(snapshot, id, span.start, span.end, {
          accessionNumber: filing?.accessionNumber ?? "",
          form: filing?.form ?? "",
          filingDate: filing?.filingDate ?? "",
          item: rule.item ?? "",
          rule: rule.id,
          canonicalUri: snapshot.ref.canonicalUri,
        }),
      });
      count += 1;
    }
  }
  return out;
}

function ensureGlobal(flags: string): string {
  return flags.includes("g") ? flags : `${flags}g`;
}

/** Locate an 8-K item heading so a rule can be scoped to the right section. */
export function itemSectionSpan(content: string, item: string): { start: number; end: number } | null {
  const re = new RegExp(`Item\\s+${item.replace(".", "\\.")}[^\\n]*`, "i");
  const m = re.exec(content);
  if (!m || m.index === undefined) return null;
  const start = m.index;
  const nextItem = /\n\s*Item\s+\d+\.\d+/i.exec(content.slice(start + m[0].length));
  const end = nextItem ? start + m[0].length + nextItem.index : content.length;
  return { start, end };
}
