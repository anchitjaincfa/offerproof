"use client";

import type { PolicyName } from "@/contracts/policy";
import type { PolicyView } from "@/demo/compute";

const ORDER: readonly PolicyName[] = ["assertive", "balanced", "conservative"];

/**
 * A real switch: all three policies were computed from the same inputs before the
 * page rendered, so changing this changes every number downstream. It never shows
 * an "expected settlement", because we have no outcome data and a forecast would
 * be a claim about employer behaviour that nothing on this page supports.
 */
export function PolicySwitcher({
  views,
  selected,
  onSelect,
}: {
  views: Readonly<Record<PolicyName, PolicyView>>;
  selected: PolicyName;
  onSelect: (p: PolicyName) => void;
}) {
  const current = views[selected];

  return (
    <div className="rounded-lg border border-rule bg-paper-raised">
      <fieldset className="px-6 pt-5">
        <legend className="mb-1 text-[10px] font-medium uppercase tracking-[0.16em] text-ink-faint">
          Negotiating policy
        </legend>
        <p className="mb-4 text-xs leading-relaxed text-ink-faint">
          λ is the share of your opening gap you assume the employer closes. A lower λ assumes they concede
          less, so it opens higher.
        </p>

        <div className="grid gap-px overflow-hidden rounded-md border border-rule bg-rule sm:grid-cols-3">
          {ORDER.map((p) => {
            const v = views[p];
            const active = p === selected;
            return (
              <label
                key={p}
                className={`relative cursor-pointer bg-paper-raised px-4 py-3.5 transition-colors ${
                  active ? "bg-accent-soft" : "hover:bg-paper-sunken"
                } focus-within:outline-2 focus-within:outline-offset-[-2px] focus-within:outline-accent`}
              >
                <input
                  type="radio"
                  name="op-policy"
                  value={p}
                  checked={active}
                  onChange={() => onSelect(p)}
                  className="sr-only"
                />
                <span className={`block text-sm font-semibold ${active ? "text-accent-ink" : "text-ink"}`}>
                  {v.policyLabel}
                </span>
                <span className={`tnum mt-0.5 block font-mono text-[11px] ${active ? "text-accent-ink" : "text-ink-faint"}`}>
                  λ = {v.lambda.toFixed(2)}
                </span>
                <span className={`tnum mt-2 block text-lg font-semibold ${active ? "text-accent-ink" : "text-ink-soft"}`}>
                  {v.expectedRecurringCash.compact}
                </span>
                <span className={`block text-[11px] ${active ? "text-accent-ink/80" : "text-ink-faint"}`}>
                  recurring ask
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <p className="px-6 py-4 text-sm leading-relaxed text-ink-soft">
        If they close about{" "}
        <span className="tnum font-medium text-ink">{(current.lambda * 100).toFixed(0)}%</span> of the gap this
        opening creates, you land on your target of{" "}
        <span className="tnum font-medium text-ink">{current.targetRecurring.text}</span>.
      </p>

      <p className="border-t border-rule px-6 py-3 text-xs leading-relaxed text-ink-faint">
        There is no settlement forecast on this page and there will not be one until we have outcome data.
        This is the policy we are running, not a prediction of what the employer does.
      </p>
    </div>
  );
}
