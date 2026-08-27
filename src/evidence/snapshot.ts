import { createHash } from "node:crypto";
import type { Passage, SourceKind, SourceRef } from "@/contracts/evidence";
// provenance.ts imports only the RetrievalMode TYPE from here, so this is not a runtime cycle.
import { classifyProvenance } from "./provenance";

/**
 * How a snapshot's bytes were obtained.
 *
 * - `live`      — fetched over the network during this run.
 * - `captured`  — a verbatim, byte-preserved capture of a real public document
 *                 that ships with the repo so tests and the demo work offline.
 *                 The document itself is real and independently verifiable via
 *                 its locator, so it remains `public_real`.
 * - `synthetic` — illustrative data authored by us. NEVER `public_real`.
 */
export type RetrievalMode = "live" | "captured" | "synthetic";

/**
 * An immutable capture of a source document.
 *
 * Retrieval and extraction are deliberately separate steps. Every downstream
 * agent extracts from THIS object rather than fetching independently, so two
 * agents can never quote two different versions of the same filing.
 */
export interface SourceSnapshot {
  readonly key: string;
  readonly ref: SourceRef;
  /** Normalized plain text. Passage offsets index into exactly this string. */
  readonly content: string;
  readonly contentSha256: string;
  readonly byteLength: number;
  readonly retrievalMode: RetrievalMode;
  readonly capturedAt: string;
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function utf8Bytes(input: string): Uint8Array {
  return new TextEncoder().encode(input);
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

export interface MakeSnapshotInput {
  readonly key: string;
  readonly kind: SourceKind;
  readonly canonicalUri: string;
  readonly publisher: string;
  readonly publishedAt: string | null;
  readonly content: string;
  readonly retrievalMode: RetrievalMode;
  readonly fetchedAt: string;
}

/** Build an immutable snapshot. Pure: no network, no clock, no DB. */
export function makeSnapshot(input: MakeSnapshotInput): SourceSnapshot {
  const ref: SourceRef = Object.freeze({
    key: input.key,
    kind: input.kind,
    canonicalUri: input.canonicalUri,
    publisher: input.publisher,
    provenance: classifyProvenance({ kind: input.kind, retrievalMode: input.retrievalMode }),
    fetchedAt: input.fetchedAt,
    publishedAt: input.publishedAt,
  });
  return Object.freeze({
    key: input.key,
    ref,
    content: input.content,
    contentSha256: sha256Hex(input.content),
    byteLength: utf8Bytes(input.content).length,
    retrievalMode: input.retrievalMode,
    capturedAt: input.fetchedAt,
  });
}

/**
 * Cut a Passage out of a snapshot BY OFFSET. `exactText` is a slice of
 * `snapshot.content`, so it byte-matches the snapshot by construction — there
 * is no code path in which a passage's quote was typed by hand.
 */
export function passageFromSpan(
  snapshot: SourceSnapshot,
  id: string,
  charStart: number,
  charEnd: number,
  locator: Readonly<Record<string, string | number>> = {},
): Passage {
  if (charStart < 0 || charEnd > snapshot.content.length || charStart >= charEnd) {
    throw new RangeError(`passageFromSpan(): span [${charStart},${charEnd}) out of bounds for ${snapshot.key}`);
  }
  return Object.freeze({
    id,
    sourceKey: snapshot.key,
    exactText: snapshot.content.slice(charStart, charEnd),
    locator: Object.freeze({
      ...locator,
      charStart,
      charEnd,
      contentSha256: snapshot.contentSha256,
    }),
  });
}

/** Re-derive the passage from its snapshot and require a byte-for-byte match. */
export function verifyPassageAgainstSnapshot(passage: Passage, snapshot: SourceSnapshot): boolean {
  if (passage.sourceKey !== snapshot.key) return false;
  const start = passage.locator.charStart;
  const end = passage.locator.charEnd;
  if (typeof start !== "number" || typeof end !== "number") return false;
  if (start < 0 || end > snapshot.content.length || start >= end) return false;
  return bytesEqual(utf8Bytes(snapshot.content.slice(start, end)), utf8Bytes(passage.exactText));
}
