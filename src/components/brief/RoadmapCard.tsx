/**
 * Not built yet.
 *
 * The alternative — a route that accepts input and returns something that looks
 * like an answer — is worse than an empty space, because a reader cannot tell it
 * apart from the parts that work. A disabled card that says exactly what it will
 * do is more credible than a half-working feature, and costs us nothing.
 */
export function RoadmapCard({
  title,
  what,
  blocker,
  eta,
}: {
  title: string;
  what: string;
  blocker: string;
  eta?: string;
}) {
  return (
    <div
      aria-disabled="true"
      className="relative rounded-md border border-dashed border-rule bg-paper-sunken/60 p-5"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="rounded-sm border border-rule bg-paper-raised px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.12em] text-ink-faint">
          Roadmap · not built
        </span>
        {eta ? <span className="text-[10px] uppercase tracking-[0.12em] text-ink-faint">{eta}</span> : null}
      </div>
      <h3 className="text-sm font-semibold text-ink-soft">{title}</h3>
      <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">{what}</p>
      <p className="mt-2 text-xs leading-relaxed text-ink-faint">
        <span className="font-medium">Why it is not here yet:</span> {blocker}
      </p>
      <button
        type="button"
        disabled
        className="mt-3.5 cursor-not-allowed rounded-md border border-rule px-3 py-1.5 text-xs font-medium text-ink-faint opacity-60"
      >
        Unavailable
      </button>
    </div>
  );
}
