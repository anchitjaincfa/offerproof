"use client";

import Link from "next/link";
import { useState } from "react";
import { RoadmapCard } from "@/components/brief/RoadmapCard";
import { CountdownTimer } from "./CountdownTimer";
import { FieldWithProvenance } from "./FieldWithProvenance";

export interface IntakeExample {
  readonly employerName: string;
  readonly roleTitle: string;
  readonly locationLabel: string;
  readonly baseSalary: string;
  readonly bonusPct: string;
  readonly signingBonus: string;
  readonly equityUnits: string;
  readonly equityPrice: string;
  readonly vestingMonths: string;
  readonly cliffMonths: string;
  readonly startDate: string;
  readonly deadlineLocal: string;
  readonly letterText: string;
}

export function IntakeForm({ example }: { example: IntakeExample }) {
  const [loaded, setLoaded] = useState(false);
  const [letter, setLetter] = useState("");
  const [deadline, setDeadline] = useState("");

  const deadlineIso = toIso(deadline);
  const gen = loaded ? "example" : "blank";

  function loadExample() {
    setLoaded(true);
    setLetter(example.letterText);
    setDeadline(example.deadlineLocal);
  }

  function clearAll() {
    setLoaded(false);
    setLetter("");
    setDeadline("");
  }

  return (
    <div className="space-y-12">
      {/* -------------------------------------------------- */}
      <section aria-labelledby="op-paste">
        <h2 id="op-paste" className="font-display text-2xl tracking-tight">
          1 · The offer
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
          Paste the letter, or the email, or the four lines the recruiter sent you on Slack. Whatever you
          actually have.
        </p>

        <div className="mt-5 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <div>
            <label htmlFor="op-letter" className="mb-2 block text-xs font-medium uppercase tracking-[0.14em] text-ink-faint">
              Offer text
            </label>
            <textarea
              id="op-letter"
              value={letter}
              onChange={(e) => setLetter(e.target.value)}
              rows={12}
              placeholder="Dear …"
              className="w-full rounded-md border border-rule bg-paper-raised p-4 font-mono text-[12.5px] leading-relaxed text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={loadExample}
                className="rounded-md bg-ink px-4 py-2 text-xs font-medium text-paper transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Load the worked example
              </button>
              <button
                type="button"
                onClick={clearAll}
                className="rounded-md border border-rule px-4 py-2 text-xs font-medium text-ink transition-colors hover:bg-paper-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Clear
              </button>
              <span className="text-xs text-ink-faint">
                {loaded ? "Fields below are filled from the simulated example." : "Or fill the fields below yourself."}
              </span>
            </div>
          </div>

          <div className="space-y-4">
            <RoadmapCard
              title="Upload a PDF or DOCX"
              what="Drop the signed PDF and we extract the terms, keeping the page and line number behind every field so you can check any of them against the original."
              blocker="File extraction is not wired into this deployment. Paste the text instead — it loses the page numbers, nothing else."
            />
            <RoadmapCard
              title="Automatic parsing"
              what="Reads the letter and fills every field below, each one tagged with the passage it came from and how confident the parser is."
              blocker="There is no model key in this deployment, so nothing would actually be reading your letter. A parser that returns confident-looking output it did not derive is the exact failure this product exists to prevent."
            />
          </div>
        </div>
      </section>

      {/* -------------------------------------------------- */}
      <section aria-labelledby="op-fields">
        <h2 id="op-fields" className="font-display text-2xl tracking-tight">
          2 · The terms, and where each one came from
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
          Every field is yours to correct, and correcting one re-tags it as yours. Fields the parser could not
          read are blank and marked — we do not fill those with a plausible guess, because a plausible guess is
          the one you would not check.
        </p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <FieldWithProvenance
            key={`${gen}-employer`}
            label="Employer"
            initialValue={loaded ? example.employerName : ""}
            origin={loaded ? "parser" : "default"}
            confidence={0.99}
            unreadable={!loaded}
            help="Named in the letterhead."
          />
          <FieldWithProvenance
            key={`${gen}-role`}
            label="Role title"
            initialValue={loaded ? example.roleTitle : ""}
            origin={loaded ? "parser" : "default"}
            confidence={0.97}
            unreadable={!loaded}
            help="As written in the letter."
          />
          <FieldWithProvenance
            key={`${gen}-level`}
            label="Internal level"
            origin="default"
            confidence={null}
            unreadable
            help=""
            placeholder="L6, IC4, P5…"
          />
          <FieldWithProvenance
            key={`${gen}-location`}
            label="Location"
            initialValue={loaded ? example.locationLabel : ""}
            origin={loaded ? "parser" : "default"}
            confidence={0.94}
            unreadable={!loaded}
            help="Drives which pay geography we compare against."
          />
          <FieldWithProvenance
            key={`${gen}-base`}
            label="Base salary"
            initialValue={loaded ? example.baseSalary : ""}
            origin={loaded ? "parser" : "default"}
            confidence={0.98}
            unreadable={!loaded}
            prefix="$"
            suffix="/ yr"
            type="text"
            help="Base only. Not base plus bonus — those are different units and we keep them apart everywhere."
          />
          <FieldWithProvenance
            key={`${gen}-bonus`}
            label="Target bonus"
            initialValue={loaded ? example.bonusPct : ""}
            origin={loaded ? "parser" : "default"}
            confidence={0.91}
            unreadable={!loaded}
            suffix="% of base"
            help="Target, not guaranteed. We credit it at a published attainment prior rather than at 100%."
          />
          <FieldWithProvenance
            key={`${gen}-signing`}
            label="Signing bonus"
            initialValue={loaded ? example.signingBonus : ""}
            origin={loaded ? "parser" : "default"}
            confidence={0.88}
            unreadable={!loaded}
            prefix="$"
            help="One-time. It does not compound, and we never let it stand in for base without saying so."
          />
          <FieldWithProvenance
            key={`${gen}-clawback`}
            label="Signing-bonus clawback window"
            origin="default"
            confidence={null}
            unreadable
            suffix="months"
            help=""
          />
          <FieldWithProvenance
            key={`${gen}-units`}
            label="Equity units granted"
            initialValue={loaded ? example.equityUnits : ""}
            origin={loaded ? "parser" : "default"}
            confidence={0.72}
            unreadable={!loaded}
            help="Units, not dollars. If the letter only gives you a dollar value, say so — it changes what we can compute."
          />
          <FieldWithProvenance
            key={`${gen}-price`}
            label="Price the grant was quoted at"
            initialValue={loaded ? example.equityPrice : ""}
            origin={loaded ? "parser" : "default"}
            confidence={0.61}
            unreadable={!loaded}
            prefix="$"
            help="And on what basis: market close, 409A, or last preferred round. The last of those is the one that overstates the grant."
          />
          <FieldWithProvenance
            key={`${gen}-vest`}
            label="Vesting period"
            initialValue={loaded ? example.vestingMonths : ""}
            origin={loaded ? "parser" : "default"}
            confidence={0.86}
            unreadable={!loaded}
            suffix="months"
            help=""
          />
          <FieldWithProvenance
            key={`${gen}-cliff`}
            label="Cliff"
            initialValue={loaded ? example.cliffMonths : ""}
            origin={loaded ? "parser" : "default"}
            confidence={0.86}
            unreadable={!loaded}
            suffix="months"
            help=""
          />
          <FieldWithProvenance
            key={`${gen}-accel`}
            label="Acceleration on change of control"
            origin="default"
            confidence={null}
            unreadable
            help=""
            placeholder="single trigger / double trigger / none"
          />
          <FieldWithProvenance
            key={`${gen}-reloc`}
            label="Relocation allowance"
            origin="default"
            confidence={null}
            unreadable
            prefix="$"
            help=""
          />
          <FieldWithProvenance
            key={`${gen}-start`}
            label="Start date"
            initialValue={loaded ? example.startDate : ""}
            origin={loaded ? "parser" : "default"}
            confidence={0.93}
            unreadable={!loaded}
            type="date"
            help=""
          />
        </div>
      </section>

      {/* -------------------------------------------------- */}
      <section aria-labelledby="op-deadline">
        <h2 id="op-deadline" className="font-display text-2xl tracking-tight">
          3 · The deadline
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
          If they gave you a date, put it here. An exploding offer changes the shape of the whole reply — and
          the deadline itself is usually negotiable, which is easier to remember when you can see the clock.
        </p>

        <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <div className="rounded-md border border-rule bg-paper-raised p-4">
            <label htmlFor="op-deadline-input" className="mb-2 block text-sm font-medium text-ink">
              Decision deadline
            </label>
            <input
              id="op-deadline-input"
              type="datetime-local"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="tnum w-full rounded-sm border border-rule bg-paper px-2.5 py-2 text-sm text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            />
            <p className="mt-2 text-xs leading-relaxed text-ink-soft">
              Leave it blank if none was given. We would rather show nothing than invent urgency.
            </p>
          </div>
          <div className="sm:w-[260px]">
            <CountdownTimer deadlineIso={deadlineIso} />
          </div>
        </div>
      </section>

      {/* -------------------------------------------------- */}
      <section className="rounded-lg border border-rule bg-paper-sunken p-6">
        <h2 className="font-display text-xl tracking-tight">Next: your leverage</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
          The offer is only half the input. The other half is your target, your true minimum and what you are
          willing to trade — and those are yours to state, not ours to infer.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Link
            href="/leverage"
            className="rounded-md bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Continue to the leverage questionnaire
          </Link>
          <Link
            href="/demo"
            className="rounded-md border border-rule px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-paper-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Skip ahead and read a finished brief
          </Link>
        </div>
        <p className="mt-4 text-xs leading-relaxed text-ink-faint">
          Nothing on this page is stored in this deployment — there is no database attached to it. This is the
          intake surface, shown honestly, not a live queue.
        </p>
      </section>
    </div>
  );
}

function toIso(local: string): string | null {
  if (!local) return null;
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
