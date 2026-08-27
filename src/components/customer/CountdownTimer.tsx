"use client";

import { useEffect, useState } from "react";

/**
 * The exploding-offer clock.
 *
 * It renders the fixed deadline on the server and only starts counting after
 * mount, because a live clock rendered during SSR mismatches on hydration — and a
 * component whose whole job is to be trustworthy about time should not be the one
 * throwing hydration warnings.
 */
export function CountdownTimer({
  deadlineIso,
  label = "Decision deadline",
  compact = false,
}: {
  deadlineIso: string | null;
  label?: string;
  compact?: boolean;
}) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    if (!deadlineIso) return;
    const tick = () => setNow(Date.now());
    // The first tick is deferred to the next frame rather than called
    // synchronously here: a synchronous setState inside an effect triggers a
    // cascading render, and rAF still lands before the user perceives a delay.
    const first = window.requestAnimationFrame(tick);
    const t = window.setInterval(tick, 1000);
    return () => {
      window.cancelAnimationFrame(first);
      window.clearInterval(t);
    };
  }, [deadlineIso]);

  if (!deadlineIso) {
    return (
      <div className="rounded-md border border-dashed border-rule px-4 py-3">
        <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-ink-faint">{label}</p>
        <p className="mt-1 text-sm text-ink-soft">None given</p>
        <p className="mt-0.5 text-xs text-ink-faint">
          If a deadline was stated verbally, add it — it changes how hard the first reply has to work.
        </p>
      </div>
    );
  }

  const deadline = new Date(deadlineIso);
  const printed = deadline.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });

  const remaining = now === null ? null : deadline.getTime() - now;
  const expired = remaining !== null && remaining <= 0;
  const urgent = remaining !== null && remaining > 0 && remaining < 48 * 3600_000;

  const tone = expired
    ? "border-critical/45 bg-critical/[0.07] text-critical"
    : urgent
      ? "border-high/45 bg-high/[0.07] text-high"
      : "border-rule bg-paper-sunken text-ink";

  return (
    <div className={`rounded-md border px-4 py-3 ${tone}`}>
      <p className="text-[10px] font-medium uppercase tracking-[0.14em] opacity-80">{label}</p>
      {remaining === null ? (
        <p className="tnum mt-1 text-lg font-semibold tabular-nums">—</p>
      ) : expired ? (
        <p className="mt-1 text-lg font-semibold">Passed</p>
      ) : (
        <div className="mt-1 flex items-baseline gap-2.5">
          <Unit n={Math.floor(remaining / 86_400_000)} u="d" />
          <Unit n={Math.floor(remaining / 3_600_000) % 24} u="h" />
          <Unit n={Math.floor(remaining / 60_000) % 60} u="m" />
          {compact ? null : <Unit n={Math.floor(remaining / 1000) % 60} u="s" />}
        </div>
      )}
      <p className="mt-1 text-xs opacity-75">{printed}</p>
      {urgent && !expired ? (
        <p className="mt-1.5 text-xs leading-relaxed opacity-90">
          Under 48 hours. Asking for more time is itself a negotiable term, and asking for it costs you nothing.
        </p>
      ) : null}
    </div>
  );
}

function Unit({ n, u }: { n: number; u: string }) {
  return (
    <span className="tnum text-lg font-semibold leading-none">
      {String(n).padStart(2, "0")}
      <span className="ml-0.5 text-[11px] font-normal opacity-70">{u}</span>
    </span>
  );
}
