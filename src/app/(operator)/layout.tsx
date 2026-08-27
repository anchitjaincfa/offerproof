import type { Metadata } from "next";
import type { ReactNode } from "react";
import { OperatorShell } from "@/components/operator/OperatorShell";
import "../../lib/pdf/print.css";
import { OPERATOR_NAME, OPS_NAV } from "./_lib/console";

/**
 * The operator console.
 *
 * Server layout, client shell. The shell needs `usePathname` to mark the active
 * surface, so it is a client component; nothing else about the console is.
 *
 * The print stylesheet is pulled in here rather than on the one page that owns a
 * print button, because an operator prints whatever is on screen and a run
 * inspector printed without it is unreadable.
 */
export const metadata: Metadata = {
  title: {
    default: "Operator console",
    template: "%s · Operator console · Offerproof",
  },
  description:
    "Internal operator console: the SLA queue, the agent run inspector, the brief editor and its approval gate, the outcome ledger, and unit economics.",
  robots: { index: false, follow: false },
};

export default function OperatorLayout({ children }: { children: ReactNode }) {
  return (
    <OperatorShell nav={OPS_NAV} operatorName={OPERATOR_NAME}>
      {children}
    </OperatorShell>
  );
}
