"use client";

import { useId, useState } from "react";
import type { ScriptView, Tone } from "@/demo/brief";

const ORDER: readonly Tone[] = ["warm", "balanced", "firm"];

/**
 * The counter script, with a tone dial.
 *
 * The numbers never change across tones — only the framing does. That is
 * deliberate: a dial that quietly softened the ask as it softened the language
 * would be lying to the reader about what they are sending.
 */
export function ScriptBlock({ scripts }: { scripts: readonly ScriptView[] }) {
  const [idx, setIdx] = useState(1);
  const [copied, setCopied] = useState(false);
  const sliderId = useId();
  const current = scripts.find((s) => s.tone === ORDER[idx]) ?? scripts[0];

  async function copy() {
    try {
      await navigator.clipboard.writeText(`Subject: ${current.subject}\n\n${current.body}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="rounded-lg border border-rule bg-paper-raised">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-4 border-b border-rule px-6 py-4">
        <div className="min-w-[220px] flex-1">
          <label htmlFor={sliderId} className="mb-2 block text-[10px] font-medium uppercase tracking-[0.16em] text-ink-faint">
            Tone
          </label>
          <input
            id={sliderId}
            type="range"
            min={0}
            max={2}
            step={1}
            value={idx}
            onChange={(e) => setIdx(Number(e.target.value))}
            aria-valuetext={current.label}
            className="w-full accent-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          />
          <div className="mt-1 flex justify-between text-[11px] text-ink-faint">
            <span>Warm</span>
            <span>Even</span>
            <span>Firm</span>
          </div>
        </div>

        <div className="print:hidden">
          <button
            type="button"
            onClick={copy}
            className="rounded-md border border-rule px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-paper-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {copied ? "Copied" : "Copy to clipboard"}
          </button>
        </div>
      </div>

      <div className="px-6 py-5">
        <p className="mb-3 text-xs text-ink-faint">
          <span className="font-medium uppercase tracking-[0.12em]">Subject</span> · {current.subject}
        </p>
        <pre className="tnum overflow-x-auto whitespace-pre-wrap font-sans text-sm leading-relaxed text-ink">
          {current.body}
        </pre>
      </div>

      <p className="border-t border-rule px-6 py-3.5 text-xs leading-relaxed text-ink-faint">
        The numbers are identical at all three settings. Only the framing moves — if it did anything else, the
        dial would be softening your ask without telling you.
      </p>
    </div>
  );
}
