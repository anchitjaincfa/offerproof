import type { Metadata } from "next";
import Link from "next/link";
import { BriefDocument } from "@/components/brief/BriefDocument";
import { demoBriefDocumentProps } from "@/demo/props";

const DESCRIPTION =
  "A complete Offerproof brief on a simulated Staff Engineer offer at a real listed employer. " +
  "The verdict and the rule that produced it, the ask on three axes, the red flags with their " +
  "filings quoted and dated, and the counter script.";

export const metadata: Metadata = {
  title: "Worked example — a Staff Engineer offer, taken apart",
  description: DESCRIPTION,
  openGraph: {
    title: "A Staff Engineer offer, taken apart",
    description: DESCRIPTION,
    type: "article",
  },
  twitter: { card: "summary_large_image", title: "A Staff Engineer offer, taken apart", description: DESCRIPTION },
};

/**
 * The public worked example. No auth, no database, no model — every number on
 * this page is computed at build time from the fixture, so it cannot spin, cannot
 * fail, and cannot show a reader an empty state.
 */
export default function DemoPage() {
  const props = demoBriefDocumentProps();

  return (
    <>
      <div className="border-b border-rule">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-5">
          <Link
            href="/"
            className="flex items-baseline gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span className="font-display text-2xl tracking-tight">Offerproof</span>
            <span className="rounded-full border border-rule px-2 py-0.5 text-[10px] font-medium uppercase tracking-widest text-ink-faint">
              Worked example
            </span>
          </Link>
          <nav className="flex items-center gap-6 text-sm text-ink-soft">
            <Link href="/method" className="hover:text-ink">Method</Link>
            <Link href="/start" className="hover:text-ink">Start a review</Link>
          </nav>
        </div>
      </div>

      <BriefDocument {...props} />
    </>
  );
}
