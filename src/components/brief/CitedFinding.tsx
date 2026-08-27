import type { FindingView } from "@/demo/brief";
import { ProvenanceTag } from "./ProvenanceTag";
import { SeverityBadge, severityRail } from "./SeverityBadge";

/**
 * A finding renders only when it can point at an exact quoted span with a named
 * source and a date. The filter that enforces that lives in the data layer, not
 * here — this component simply has no branch for a finding without citations,
 * which is the only way to make the rule impossible to forget.
 */
export function CitedFinding({ finding }: { finding: FindingView }) {
  return (
    <article className="relative overflow-hidden rounded-md border border-rule bg-paper-raised">
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-[3px] ${severityRail(finding.severity)}`} />
      <div className="p-5 pl-6">
        <div className="mb-2.5 flex flex-wrap items-center gap-2">
          <SeverityBadge severity={finding.severity} />
          <ProvenanceTag provenance="public_real" />
          <span className="text-[10px] uppercase tracking-[0.12em] text-ink-faint">{finding.materiality}</span>
          <span className="tnum ml-auto text-[11px] text-ink-faint">
            confidence {(finding.confidence * 100).toFixed(0)}%
          </span>
        </div>

        <h3 className="text-[15px] font-semibold leading-snug text-ink">{finding.title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{finding.statement}</p>

        <ul className="mt-4 space-y-3">
          {finding.citations.map((c) => (
            <li key={c.passageId} className="border-l-2 border-rule pl-3.5">
              <blockquote className="text-[13px] leading-relaxed text-ink-soft italic">
                {"“"}
                {c.exactText}
                {"”"}
              </blockquote>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-faint">
                <a
                  href={c.sourceUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {c.sourceName}
                </a>
                <span aria-hidden="true">·</span>
                <span className="tnum">{c.locator}</span>
                {c.publishedAt ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tnum">filed {c.publishedAt}</span>
                  </>
                ) : null}
                <span aria-hidden="true">·</span>
                <span className="tnum">retrieved {c.fetchedAt}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}
