import type { Verdict } from "@/contracts/policy";

const STYLE: Readonly<Record<Verdict, { frame: string; dot: string; blurb: string }>> = {
  accept: {
    frame: "border-good/40 bg-good/[0.06]",
    dot: "bg-good",
    blurb: "The offer already clears the line you drew. Sign it.",
  },
  counter: {
    frame: "border-medium/40 bg-medium/[0.06]",
    dot: "bg-medium",
    blurb: "There is money on the table and no reason not to reach for it.",
  },
  counter_hard: {
    frame: "border-high/45 bg-high/[0.07]",
    dot: "bg-high",
    blurb: "This one needs a real counter, not a polite nudge.",
  },
  walk: {
    frame: "border-critical/45 bg-critical/[0.07]",
    dot: "bg-critical",
    blurb: "Nothing we can support gets this to your number.",
  },
};

export function VerdictBanner({
  verdict,
  verdictLabel,
  ruleId,
  ruleName,
  ruleStatement,
}: {
  verdict: Verdict;
  verdictLabel: string;
  ruleId: string;
  ruleName: string;
  ruleStatement: string;
}) {
  const s = STYLE[verdict];
  return (
    <section className={`rounded-lg border p-6 sm:p-7 ${s.frame}`} aria-labelledby="op-verdict">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <span aria-hidden="true" className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${s.dot}`} />
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-[10px] font-medium uppercase tracking-[0.18em] text-ink-faint">Verdict</p>
          <h2 id="op-verdict" className="font-display text-4xl leading-none tracking-tight sm:text-5xl">
            {verdictLabel}
          </h2>
          <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-soft">{s.blurb}</p>
        </div>
      </div>

      <div className="mt-5 border-t border-rule/70 pt-4">
        <p className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.18em] text-ink-faint">
          Produced by rule
        </p>
        <p className="text-sm">
          <code className="tnum rounded-sm bg-paper-sunken px-1.5 py-0.5 font-mono text-[12px] text-ink">
            {ruleId} · {ruleName}
          </code>
        </p>
        <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-ink-soft">{ruleStatement}</p>
      </div>
    </section>
  );
}
