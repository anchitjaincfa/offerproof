import type { QuestionView } from "@/demo/brief";

const GROUPS: readonly QuestionView["group"][] = ["The band", "The employer", "The terms", "The team"];

export function QuestionList({ questions }: { questions: readonly QuestionView[] }) {
  return (
    <div className="space-y-8">
      {GROUPS.map((g) => {
        const rows = questions.filter((q) => q.group === g);
        if (rows.length === 0) return null;
        return (
          <section key={g}>
            <h3 className="mb-3 border-b border-rule pb-2 text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
              {g}
            </h3>
            <ol className="space-y-5">
              {rows.map((q) => (
                <li key={q.n} className="grid grid-cols-[2rem_1fr] gap-x-3">
                  <span className="tnum pt-0.5 font-display text-xl leading-none text-accent">
                    {String(q.n).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium leading-snug text-ink">{q.question}</p>
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{q.why}</p>
                    {q.evidenceKey ? (
                      <a
                        href={`#finding-${q.evidenceKey}`}
                        className="mt-2 inline-block text-[11px] uppercase tracking-[0.1em] text-accent underline decoration-accent/30 underline-offset-2 hover:decoration-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        Grounded in a cited finding ↑
                      </a>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

export function DeflectionTable({
  rows,
}: {
  rows: readonly { readonly says: string; readonly reply: string }[];
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-rule">
      <table className="w-full min-w-[560px] border-collapse text-left">
        <caption className="sr-only">Common recruiter deflections and a reply for each.</caption>
        <thead>
          <tr className="border-b border-rule bg-paper-sunken text-[10px] uppercase tracking-[0.14em] text-ink-faint">
            <th scope="col" className="w-1/2 px-4 py-2.5 font-medium">If they say</th>
            <th scope="col" className="px-4 py-2.5 font-medium">You say</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.says} className="border-b border-rule align-top last:border-0">
              <th scope="row" className="px-4 py-3.5 text-sm font-normal italic leading-relaxed text-ink-faint">
                {"“"}
                {r.says}
                {"”"}
              </th>
              <td className="px-4 py-3.5 text-sm leading-relaxed text-ink">
                {"“"}
                {r.reply}
                {"”"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
