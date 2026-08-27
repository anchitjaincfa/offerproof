/**
 * A line-then-word LCS diff, written out rather than pulled in.
 *
 * No new dependencies are available to this console, and a brief is a few dozen
 * lines, so the quadratic DP is free. The point of computing it properly rather
 * than colouring whole paragraphs is that an operator reviewing an agent draft
 * needs to see the WORDS that changed — "the filing does not state a headcount"
 * replacing "laid off 340 people" is the whole story of a red-team pass.
 */

export type LineOpKind = "equal" | "insert" | "delete" | "replace";

export interface WordToken {
  readonly text: string;
  readonly kind: "equal" | "insert" | "delete";
}

export interface LineOp {
  readonly kind: LineOpKind;
  readonly left: string | null;
  readonly right: string | null;
  readonly leftNo: number | null;
  readonly rightNo: number | null;
  /** Word-level detail, present only on `replace`. */
  readonly leftWords: readonly WordToken[] | null;
  readonly rightWords: readonly WordToken[] | null;
}

function lcsTable(a: readonly string[], b: readonly string[]): Int32Array[] {
  const rows: Int32Array[] = [];
  for (let i = 0; i <= a.length; i++) rows.push(new Int32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      rows[i][j] = a[i] === b[j] ? rows[i + 1][j + 1] + 1 : Math.max(rows[i + 1][j], rows[i][j + 1]);
    }
  }
  return rows;
}

type RawOp = { kind: "equal" | "insert" | "delete"; left: string | null; right: string | null };

function rawDiff(a: readonly string[], b: readonly string[]): RawOp[] {
  const table = lcsTable(a, b);
  const out: RawOp[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: "equal", left: a[i], right: b[j] });
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      out.push({ kind: "delete", left: a[i], right: null });
      i++;
    } else {
      out.push({ kind: "insert", left: null, right: b[j] });
      j++;
    }
  }
  while (i < a.length) out.push({ kind: "delete", left: a[i++], right: null });
  while (j < b.length) out.push({ kind: "insert", left: null, right: b[j++] });
  return out;
}

/** Split into words while keeping the whitespace attached, so joins round-trip. */
function tokenize(line: string): string[] {
  return line.match(/\S+\s*/g) ?? [];
}

export function diffWords(left: string, right: string): { left: WordToken[]; right: WordToken[] } {
  const a = tokenize(left);
  const b = tokenize(right);
  const ops = rawDiff(a, b);
  const l: WordToken[] = [];
  const r: WordToken[] = [];
  for (const op of ops) {
    if (op.kind === "equal") {
      l.push({ text: op.left ?? "", kind: "equal" });
      r.push({ text: op.right ?? "", kind: "equal" });
    } else if (op.kind === "delete") {
      l.push({ text: op.left ?? "", kind: "delete" });
    } else {
      r.push({ text: op.right ?? "", kind: "insert" });
    }
  }
  return { left: l, right: r };
}

/**
 * Adjacent delete/insert runs are paired into `replace` rows so the two panes
 * stay aligned and the word diff has something to compare against. An unpaired
 * remainder stays a plain delete or insert.
 */
export function diffLines(a: readonly string[], b: readonly string[]): LineOp[] {
  const raw = rawDiff(a, b);
  const out: LineOp[] = [];
  let leftNo = 0;
  let rightNo = 0;

  let k = 0;
  while (k < raw.length) {
    const op = raw[k];
    if (op.kind === "equal") {
      leftNo++;
      rightNo++;
      out.push({ kind: "equal", left: op.left, right: op.right, leftNo, rightNo, leftWords: null, rightWords: null });
      k++;
      continue;
    }

    const deletes: string[] = [];
    const inserts: string[] = [];
    while (k < raw.length && raw[k].kind === "delete") deletes.push(raw[k++].left ?? "");
    while (k < raw.length && raw[k].kind === "insert") inserts.push(raw[k++].right ?? "");

    const paired = Math.min(deletes.length, inserts.length);
    for (let p = 0; p < paired; p++) {
      leftNo++;
      rightNo++;
      const words = diffWords(deletes[p], inserts[p]);
      out.push({
        kind: "replace",
        left: deletes[p],
        right: inserts[p],
        leftNo,
        rightNo,
        leftWords: words.left,
        rightWords: words.right,
      });
    }
    for (let p = paired; p < deletes.length; p++) {
      leftNo++;
      out.push({ kind: "delete", left: deletes[p], right: null, leftNo, rightNo: null, leftWords: null, rightWords: null });
    }
    for (let p = paired; p < inserts.length; p++) {
      rightNo++;
      out.push({ kind: "insert", left: null, right: inserts[p], leftNo: null, rightNo, leftWords: null, rightWords: null });
    }
  }
  return out;
}

export interface DiffStats {
  readonly unchanged: number;
  readonly rewritten: number;
  readonly added: number;
  readonly removed: number;
}

export function diffStats(ops: readonly LineOp[]): DiffStats {
  return {
    unchanged: ops.filter((o) => o.kind === "equal").length,
    rewritten: ops.filter((o) => o.kind === "replace").length,
    added: ops.filter((o) => o.kind === "insert").length,
    removed: ops.filter((o) => o.kind === "delete").length,
  };
}
