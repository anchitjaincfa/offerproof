"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * The console chrome.
 *
 * Five surfaces, and the nav says out loud what the console is for: agents
 * propose, a named coach ships. The operator identity in the corner is not
 * decoration — every approval on this console binds to a person.
 */
export interface NavTarget {
  readonly href: string;
  readonly label: string;
  /** Route prefix that marks this item active. */
  readonly match: string;
  readonly exact?: boolean;
}

export function OperatorShell({
  children,
  nav,
  operatorName,
}: {
  children: ReactNode;
  nav: readonly NavTarget[];
  operatorName: string;
}) {
  const pathname = usePathname();

  return (
    <div className="min-h-dvh">
      <a
        href="#operator-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-sm focus:text-paper"
      >
        Skip to content
      </a>

      <header className="border-b border-rule bg-paper-raised print:hidden">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-baseline gap-2.5">
            <Link
              href="/"
              className="font-display text-xl tracking-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Offerproof
            </Link>
            <span className="rounded-full border border-rule px-2 py-0.5 text-[10px] font-medium uppercase tracking-widest text-ink-faint">
              Operator console
            </span>
          </div>
          <div className="flex items-center gap-3 text-xs text-ink-faint">
            <span className="hidden sm:inline">Agents propose · the coach ships</span>
            <span aria-hidden="true" className="hidden sm:inline">
              ·
            </span>
            <span className="rounded-sm border border-rule bg-paper-sunken px-2 py-1 text-ink-soft">
              signed in as <span className="font-medium text-ink">{operatorName}</span>
            </span>
          </div>
        </div>

        <nav aria-label="Operator surfaces" className="mx-auto max-w-7xl px-6">
          <ul className="-mb-px flex flex-wrap gap-x-6">
            {nav.map((n) => {
              const active = n.exact ? pathname === n.match : pathname.startsWith(n.match);
              return (
                <li key={n.href}>
                  <Link
                    href={n.href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-block border-b-2 px-0.5 pb-2.5 pt-1 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      active
                        ? "border-accent font-medium text-ink"
                        : "border-transparent text-ink-soft hover:text-ink"
                    }`}
                  >
                    {n.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>

      <main id="operator-main" className="mx-auto max-w-7xl px-6 pb-20 pt-10">
        {children}
      </main>

      <footer className="mx-auto max-w-7xl px-6 pb-14 text-[11px] leading-relaxed text-ink-faint print:hidden">
        <p className="border-t border-rule pt-6">
          Internal surface. Nothing here is customer-visible, and nothing here describes a real candidate
          or a real offer. Offerproof provides compensation research and negotiation coaching; it is not
          legal, tax, or financial advice, and it is not a law firm.
        </p>
      </footer>
    </div>
  );
}
