import type { NormalizationView, PolicyView } from "@/demo/compute";

/**
 * The strip a reader screenshots and sends to their partner before deciding.
 *
 * It carries the four numbers that actually settle the question, and it keeps
 * the delta visible next to the ask so the pair can never be read as one figure.
 */
export function KeyNumbers({
  view,
  normalization,
}: {
  view: PolicyView;
  normalization: NormalizationView;
}) {
  const cells = [
    {
      k: "On the table",
      v: normalization.recurringCash.text,
      sub: "recurring cash, bonus credited",
      tone: "text-ink-soft",
      delta: null,
    },
    {
      k: "Your minimum",
      v: view.minimumRecurring.text,
      sub: "you set this; we never do",
      tone: "text-sim",
      delta: null,
    },
    {
      k: "Your target",
      v: view.targetRecurring.text,
      sub: "the easy-yes number",
      tone: "text-ink-soft",
      delta: null,
    },
    {
      k: "What to ask for",
      v: view.requestedBaseSalary.text,
      sub: "base salary — the figure you say",
      tone: "text-ink",
      delta: view.requests[0]?.delta.text ?? null,
    },
  ];

  return (
    <div className="grid gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-4">
      {cells.map((c) => (
        <div key={c.k} className="bg-paper-raised px-5 py-4">
          <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">{c.k}</div>
          <div className={`tnum mt-1.5 font-display text-3xl leading-none tracking-tight ${c.tone}`}>{c.v}</div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-[11px] text-ink-faint">
            <span>{c.sub}</span>
            {c.delta ? <span className="tnum font-medium text-accent">+{c.delta}</span> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

const SECTIONS: readonly { readonly id: string; readonly label: string }[] = [
  { id: "sec-ask", label: "The ask" },
  { id: "sec-ladder", label: "The ladder" },
  { id: "sec-flags", label: "Red flags" },
  { id: "sec-equity", label: "Equity" },
  { id: "sec-questions", label: "Twelve questions" },
  { id: "sec-script", label: "The script" },
];

export function BriefNav() {
  return (
    <nav aria-label="Sections of this brief" className="op-noprint border-y border-rule">
      <ul className="flex flex-wrap gap-x-6 gap-y-1.5 py-3">
        {SECTIONS.map((s) => (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              className="text-xs text-ink-faint underline decoration-transparent underline-offset-4 transition-colors hover:text-ink hover:decoration-rule focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
