import type { LadderItemView } from "@/demo/compute";

const TIERS = [
  {
    key: "must_have" as const,
    label: "Must have",
    note: "Without these the offer does not clear the line you drew. Hold them.",
    accent: "text-critical",
    rail: "bg-critical",
  },
  {
    key: "should_have" as const,
    label: "Should have",
    note: "Real money, and the first things to trade if you need to give something.",
    accent: "text-high",
    rail: "bg-high",
  },
  {
    key: "nice_to_have" as const,
    label: "Nice to have",
    note: "Cheap for them, useful to you. Concede these visibly and early — they buy goodwill.",
    accent: "text-low",
    rail: "bg-low",
  },
];

export function AskLadder({ items }: { items: readonly LadderItemView[] }) {
  return (
    <div className="grid gap-5 sm:grid-cols-3">
      {TIERS.map((t) => {
        const rows = items.filter((i) => i.tier === t.key);
        return (
          <section key={t.key} className="rounded-md border border-rule bg-paper-raised">
            <header className="border-b border-rule px-5 py-3.5">
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${t.rail}`} />
                <h3 className={`text-xs font-semibold uppercase tracking-[0.14em] ${t.accent}`}>{t.label}</h3>
                <span className="tnum ml-auto text-xs text-ink-faint">{rows.length}</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-faint">{t.note}</p>
            </header>
            <ol className="divide-y divide-rule">
              {rows.map((i) => (
                <li key={i.label} className="px-5 py-4">
                  <h4 className="text-sm font-semibold leading-snug text-ink">{i.label}</h4>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">{i.detail}</p>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
