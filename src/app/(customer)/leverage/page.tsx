import type { Metadata } from "next";
import { LeverageForm } from "@/components/customer/LeverageForm";
import { Shell } from "@/components/customer/Shell";

export const metadata: Metadata = {
  title: "Your leverage",
  description:
    "Target, true minimum, BATNA, what you would trade, and how hard to push. The walk-away number is yours — Offerproof never invents one.",
};

export default function LeveragePage() {
  return (
    <Shell step={{ n: 2, of: 3, label: "Your leverage" }}>
      <main className="mx-auto max-w-5xl px-6 pb-20">
        <header className="border-b border-rule py-10">
          <p className="mb-3 text-xs font-medium uppercase tracking-[0.18em] text-accent">Leverage</p>
          <h1 className="font-display text-4xl leading-[1.08] tracking-tight sm:text-5xl">
            Now tell us your line.
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-ink-soft">
            Seven questions. Each one is here because it changes a specific number in your brief, and each one
            says which. If a question does not obviously earn its place, we should not be asking it.
          </p>
          <div className="mt-6 rounded-md border border-sim/40 bg-sim-soft/50 p-4 sm:max-w-2xl">
            <p className="text-sm leading-relaxed text-sim">
              <span className="font-semibold">The walk-away number is yours.</span> We will never infer it,
              suggest it, or move it after you have set it. A negotiation service that picks your floor for you
              is negotiating against you.
            </p>
          </div>
        </header>

        <div className="py-12">
          <LeverageForm />
        </div>
      </main>
    </Shell>
  );
}
