import type { RedTeamClaim, StrikeReason } from "@/demo/operator/types";

/**
 * The Red Team report: every claim the writer made, and what happened to it.
 *
 * The distinction the layout exists to enforce: a STRUCK claim is a claim the
 * red team removed and the coach rewrote — the brief is fine. A BLOCKED claim is
 * one whose quoted span no longer matches its source, and that stops delivery
 * outright. It is not a warning, it does not get a yellow chip, and it does not
 * sit in the same visual bucket as a rewritten sentence.
 */
const REASON: Readonly<Record<StrikeReason, { label: string; gloss: string }>> = {
  unsupported_material_claim: {
    label: "Unsupported material claim",
    gloss: "A characterisation the evidence does not carry.",
  },
  untraceable_number: {
    label: "Untraceable number",
    gloss: "A figure that appears in no cited passage and no calculation.",
  },
  quote_mismatch: {
    label: "Quote mismatch",
    gloss: "The stored span and the source text at that locator differ.",
  },
  prohibited_legal_conclusion: {
    label: "Prohibited legal conclusion",
    gloss: "Enforceability, validity or advice. We are not a law firm.",
  },
};

export function RedTeamReport({
  claims,
  mismatch,
}: {
  claims: readonly RedTeamClaim[];
  mismatch: {
    readonly publisher: string;
    readonly locator: string;
    readonly canonicalUri: string;
    readonly storedQuote: string;
    readonly sourceQuote: string;
  } | null;
}) {
  const blocked = claims.filter((c) => c.deliveryBlocking);
  const struck = claims.filter((c) => c.outcome === "struck");
  const kept = claims.filter((c) => c.outcome === "kept");

  return (
    <div className="divide-y divide-rule">
      <div className="flex flex-wrap gap-x-6 gap-y-2 px-5 py-3.5 text-[11px]">
        <Tally n={kept.length} label="kept" tone="text-good" />
        <Tally n={struck.length} label="struck and rewritten" tone="text-medium" />
        <Tally n={blocked.length} label="blocking delivery" tone="text-critical" />
      </div>

      {blocked.length > 0 ? (
        <section className="bg-critical/6 px-5 py-5">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-critical">
            Delivery-blocking
          </h3>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ink-soft">
            These are not warnings. Nothing built on a span that no longer matches its source may reach a
            customer, and the approve control stays disabled until each one is re-anchored or removed.
          </p>
          <ul className="mt-4 space-y-4">
            {blocked.map((c) => (
              <ClaimCard key={c.id} claim={c} />
            ))}
          </ul>

          {mismatch ? (
            <div className="mt-5 rounded-md border border-critical/40 bg-paper-raised p-4">
              <h4 className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">
                Side by side · {mismatch.publisher} · {mismatch.locator}
              </h4>
              <div className="mt-3 grid gap-4 md:grid-cols-2">
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-ink-faint">
                    Stored on the run
                  </p>
                  <blockquote className="mt-1.5 border-l-2 border-rule pl-3 text-[13px] italic leading-relaxed text-ink-soft">
                    {mismatch.storedQuote}
                  </blockquote>
                </div>
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-critical">
                    Source text today
                  </p>
                  <blockquote className="mt-1.5 border-l-2 border-critical/50 pl-3 text-[13px] italic leading-relaxed text-ink-soft">
                    {mismatch.sourceQuote}
                  </blockquote>
                </div>
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-ink-faint">
                <a
                  href={mismatch.canonicalUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-print-url
                  className="underline decoration-rule underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Open the source at this locator
                </a>
              </p>
            </div>
          ) : null}
        </section>
      ) : null}

      {struck.length > 0 ? (
        <section className="px-5 py-5">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-medium">
            Struck by the red team
          </h3>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ink-soft">
            Removed from the agent draft. Each was rewritten by the coach to the fact underneath it, or
            dropped where there was no fact underneath it.
          </p>
          <ul className="mt-4 space-y-4">
            {struck.map((c) => (
              <ClaimCard key={c.id} claim={c} />
            ))}
          </ul>
        </section>
      ) : null}

      {kept.length > 0 ? (
        <section className="px-5 py-5">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-good">Kept</h3>
          <ul className="mt-3 space-y-3">
            {kept.map((c) => (
              <li key={c.id} className="flex gap-3">
                <code className="tnum shrink-0 pt-0.5 font-mono text-[10px] text-ink-faint">{c.id}</code>
                <div className="min-w-0">
                  <p className="text-[13px] leading-relaxed text-ink">{c.text}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-ink-faint">{c.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function ClaimCard({ claim }: { claim: RedTeamClaim }) {
  const reason = claim.reason ? REASON[claim.reason] : null;
  const tone = claim.deliveryBlocking ? "border-critical/45" : "border-medium/40";
  return (
    <li className={`rounded-md border bg-paper-raised p-4 ${tone}`}>
      <div className="flex flex-wrap items-center gap-2">
        <code className="tnum font-mono text-[10px] text-ink-faint">{claim.id}</code>
        {reason ? (
          <span
            className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] ${
              claim.deliveryBlocking
                ? "border-critical/50 bg-critical/12 text-critical"
                : "border-medium/45 bg-medium/12 text-medium"
            }`}
          >
            {reason.label}
          </span>
        ) : null}
        {claim.deliveryBlocking ? (
          <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-critical">
            blocks delivery
          </span>
        ) : null}
        {claim.citationPassageId ? (
          <code className="ml-auto font-mono text-[10px] text-ink-faint">{claim.citationPassageId}</code>
        ) : null}
      </div>
      <p className="mt-2.5 text-[13px] leading-relaxed text-ink line-through decoration-ink-faint/50">
        {claim.text}
      </p>
      <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">{claim.detail}</p>
      {reason ? <p className="mt-1 text-[11px] leading-relaxed text-ink-faint">{reason.gloss}</p> : null}
    </li>
  );
}

function Tally({ n, label, tone }: { n: number; label: string; tone: string }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className={`tnum text-[15px] font-semibold ${tone}`}>{n}</span>
      <span className="text-ink-faint">{label}</span>
    </span>
  );
}
