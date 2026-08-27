/**
 * Provenance recorder.
 *
 * Every value the parser emits goes through here, which means every value gets
 * an OfferField carrying origin, confidence and a passage id, and every passage
 * carries the exact character offsets it came from. Nothing reaches ParsedOffer
 * without passing this bookkeeping - that is the mechanism, not a convention.
 */

import type { OfferField } from "@/contracts/offer";
import type { Passage } from "@/contracts/evidence";

import { passageIdFor, widenToSentence, type Span } from "./text";

export interface UnresolvedField {
  readonly path: string;
  /** Why this stayed null. Shown to the user; must name the ambiguity. */
  readonly reason: string;
  readonly passageId: string | null;
}

export class Recorder {
  private readonly fieldList: OfferField[] = [];
  private readonly unresolvedList: UnresolvedField[] = [];
  private readonly passageMap = new Map<string, Passage>();

  private readonly raw: string;
  private readonly sourceKey: string;

  constructor(raw: string, sourceKey: string) {
    this.raw = raw;
    this.sourceKey = sourceKey;
  }

  /**
   * Register a passage for a span and return its id. The quoted text is widened
   * to the surrounding sentence so a reader sees the claim in context, and it is
   * an exact contiguous slice of the ORIGINAL document - never a cleaned copy.
   */
  passage(valueSpan: Span, label: string): string {
    const wide = widenToSentence(this.raw, valueSpan);
    const id = passageIdFor(wide);
    if (!this.passageMap.has(id)) {
      this.passageMap.set(id, {
        id,
        sourceKey: this.sourceKey,
        exactText: this.raw.slice(wide.start, wide.end),
        locator: {
          label,
          start: wide.start,
          end: wide.end,
          valueStart: valueSpan.start,
          valueEnd: valueSpan.end,
          valueText: this.raw.slice(valueSpan.start, valueSpan.end),
        },
      });
    }
    return id;
  }

  /** Record an extracted value together with the span that produced it. */
  field(path: string, value: unknown, confidence: number, valueSpan: Span | null, label = path): void {
    const passageId = valueSpan === null ? null : this.passage(valueSpan, label);
    this.fieldList.push({
      path,
      value,
      origin: "parser",
      confidence: clamp01(confidence),
      passageId,
      span: toTuple(valueSpan),
    });
  }

  /** A value supplied by the caller rather than read from the document. */
  hintField(path: string, value: unknown): void {
    this.fieldList.push({ path, value, origin: "user", confidence: 1, passageId: null, span: null });
  }

  /** A value we chose in the absence of evidence, e.g. workMode "unknown". */
  defaultField(path: string, value: unknown): void {
    this.fieldList.push({ path, value, origin: "default", confidence: 0, passageId: null, span: null });
  }

  /**
   * The document says something about this field but the value cannot be pinned
   * down. Emits an explicit null field plus a reason. This is a RESULT, not a
   * failure: "we saw a deadline and could not compute it" is far more useful
   * than either silence or a guess.
   */
  ambiguous(path: string, reason: string, valueSpan: Span | null, label = path): void {
    const passageId = valueSpan === null ? null : this.passage(valueSpan, label);
    this.fieldList.push({
      path,
      value: null,
      origin: "parser",
      confidence: 0,
      passageId,
      // The span of the text that WAS found but could not be resolved, so a
      // reviewer can see exactly what defeated the extractor.
      span: toTuple(valueSpan),
    });
    this.unresolvedList.push({ path, reason, passageId });
  }

  get fields(): readonly OfferField[] {
    return this.fieldList;
  }

  get unresolved(): readonly UnresolvedField[] {
    return this.unresolvedList;
  }

  get passages(): readonly Passage[] {
    return [...this.passageMap.values()].sort((a, b) =>
      Number(a.locator.start) - Number(b.locator.start),
    );
  }

  has(path: string): boolean {
    return this.fieldList.some((f) => f.path === path);
  }
}

function toTuple(s: Span | null): readonly [number, number] | null {
  return s === null ? null : [s.start, s.end];
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}
