import { diffLines, diffStats, type LineOp, type WordToken } from "./diff";

/**
 * Agent draft on the left, what the coach is actually shipping on the right.
 *
 * Two panes on a wide screen and one stacked pane on a narrow one, because a
 * side-by-side diff that overflows the body is worse than a stacked one. Row
 * alignment is preserved either way so a rewritten line reads as a rewrite
 * rather than as a delete followed by an unrelated insert.
 */
export function DiffView({
  leftLines,
  rightLines,
  leftLabel,
  rightLabel,
}: {
  leftLines: readonly string[];
  rightLines: readonly string[];
  leftLabel: string;
  rightLabel: string;
}) {
  const ops = diffLines(leftLines, rightLines);
  const stats = diffStats(ops);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule px-5 py-2.5 text-[11px] text-ink-faint">
        <span className="tnum">
          <strong className="font-semibold text-ink">{stats.rewritten}</strong> rewritten
        </span>
        <span className="tnum">
          <strong className="font-semibold text-ink">{stats.added}</strong> added
        </span>
        <span className="tnum">
          <strong className="font-semibold text-ink">{stats.removed}</strong> removed
        </span>
        <span className="tnum">
          <strong className="font-semibold text-ink">{stats.unchanged}</strong> unchanged
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2">
        <h4 className="border-b border-rule px-5 py-2 text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint md:border-r">
          {leftLabel}
        </h4>
        <h4 className="hidden border-b border-rule px-5 py-2 text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint md:block">
          {rightLabel}
        </h4>
      </div>

      <ol className="divide-y divide-rule">
        {ops.map((op, i) => (
          <li key={`${op.kind}-${i}`} className="grid grid-cols-1 md:grid-cols-2">
            <Pane side="left" op={op} label={leftLabel} />
            <Pane side="right" op={op} label={rightLabel} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function Pane({ side, op, label }: { side: "left" | "right"; op: LineOp; label: string }) {
  const text = side === "left" ? op.left : op.right;
  const words = side === "left" ? op.leftWords : op.rightWords;
  const lineNo = side === "left" ? op.leftNo : op.rightNo;

  const removed = op.kind === "delete" || (op.kind === "replace" && side === "left");
  const added = op.kind === "insert" || (op.kind === "replace" && side === "right");

  const tint = removed
    ? "bg-critical/8"
    : added
      ? "bg-good/8"
      : "";
  const border = side === "left" ? "md:border-r md:border-rule" : "";

  if (text === null) {
    return (
      <div
        className={`hidden px-5 py-2.5 md:block ${border} bg-paper-sunken/60`}
        aria-hidden="true"
      />
    );
  }

  return (
    <div className={`px-5 py-2.5 ${border} ${tint}`}>
      <div className="flex gap-3">
        <span className="tnum w-6 shrink-0 select-none pt-0.5 text-right text-[10px] text-ink-faint">
          {lineNo ?? ""}
        </span>
        <p className="min-w-0 text-[13px] leading-relaxed text-ink">
          <span className="sr-only">
            {label}
            {removed ? ", removed: " : added ? ", added: " : ", unchanged: "}
          </span>
          {words ? words.map((w, i) => <Word key={i} token={w} />) : text}
        </p>
      </div>
    </div>
  );
}

function Word({ token }: { token: WordToken }) {
  if (token.kind === "equal") return <span>{token.text}</span>;
  if (token.kind === "delete") {
    return (
      <span className="rounded-[2px] bg-critical/18 text-critical line-through decoration-critical/60">
        {token.text}
      </span>
    );
  }
  return <span className="rounded-[2px] bg-good/18 font-medium text-good">{token.text}</span>;
}
