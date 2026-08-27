import type { Metadata } from "next";
import Link from "next/link";
import { BriefDocument } from "@/components/brief/BriefDocument";
import { demoBriefDocumentProps } from "@/demo/props";

export const metadata: Metadata = {
  title: "Your offer brief",
};

/**
 * In a deployment with a database this route loads the brief for `id` and checks
 * that it belongs to the signed-in reader. There is no database here, so it
 * renders the worked example and says so at the top rather than showing a
 * spinner, an error, or a convincing empty shell.
 */
export default async function BriefPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const props = demoBriefDocumentProps(id);

  return (
    <>
      <div className="border-b border-rule bg-paper-sunken">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <p className="max-w-2xl text-xs leading-relaxed text-ink-soft">
            <span className="font-semibold text-ink">This deployment has no database.</span> A real brief is
            loaded here and checked against the signed-in reader. Until then this route renders the public
            worked example so the surface can be reviewed end to end.
          </p>
          <Link
            href="/demo"
            className="shrink-0 rounded-md border border-rule bg-paper-raised px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Open the worked example
          </Link>
        </div>
      </div>

      <BriefDocument {...props} />
    </>
  );
}
