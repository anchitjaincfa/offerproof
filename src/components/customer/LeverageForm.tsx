"use client";

import Link from "next/link";
import { useId, useState } from "react";
import type { Axis } from "@/contracts/money";
import { LAMBDA, type PolicyName } from "@/contracts/policy";

const AXIS_LABEL: Readonly<Record<Axis, string>> = {
  A_recurring_cash: "Recurring cash — base and bonus",
  B_one_time_cash: "One-time cash — signing, buyout, relocation",
  C_equity: "Equity — the grant and its terms",
};

const AXIS_NOTE: Readonly<Record<Axis, string>> = {
  A_recurring_cash: "Compounds. Every future raise and every future offer is anchored to it.",
  B_one_time_cash: "Lands fast, does not repeat, and usually comes with a clawback.",
  C_equity: "Largest headline number, longest wait, most uncertainty about what it is actually worth.",
};

const POSTURES: readonly { readonly key: PolicyName; readonly title: string; readonly body: string }[] = [
  {
    key: "assertive",
    title: "Assertive",
    body: "Assumes they concede little, so it opens high. Use it when you are genuinely willing to walk and you have somewhere to walk to.",
  },
  {
    key: "balanced",
    title: "Balanced",
    body: "Assumes they meet you around halfway. The default, and the right choice for most people negotiating a job they want.",
  },
  {
    key: "conservative",
    title: "Conservative",
    body: "Assumes they concede readily, so it opens closer in. Use it when the relationship matters more than the last few thousand.",
  },
];

export function LeverageForm() {
  const [target, setTarget] = useState("");
  const [minimum, setMinimum] = useState("");
  const [ackMinimum, setAckMinimum] = useState(false);
  const [batna, setBatna] = useState("");
  const [order, setOrder] = useState<readonly Axis[]>(["A_recurring_cash", "C_equity", "B_one_time_cash"]);
  const [posture, setPosture] = useState<PolicyName>("balanced");
  const [substitute, setSubstitute] = useState<"yes" | "no">("yes");
  const [bridgeYears, setBridgeYears] = useState("2");
  const [stretch, setStretch] = useState<"yes" | "no">("no");

  const targetId = useId();
  const minimumId = useId();
  const batnaId = useId();
  const bridgeId = useId();

  const t = Number(target.replace(/[^0-9.]/g, ""));
  const m = Number(minimum.replace(/[^0-9.]/g, ""));
  const contradiction = t > 0 && m > 0 && m > t;

  function move(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
  }

  return (
    <div className="space-y-12">
      <Block
        n={1}
        title="Your target"
        why="The number where you sign without hesitating. Not a dream number — the one that makes this an easy yes. Everything downstream is derived from the distance between this and what they offered, so if you inflate it here, the ask that comes out will be one you cannot defend in the room."
      >
        <div className="rounded-md border border-rule bg-paper-raised p-4 sm:max-w-sm">
          <label htmlFor={targetId} className="mb-2 block text-sm font-medium text-ink">
            Target recurring cash
          </label>
          <div className="flex items-center rounded-sm border border-rule bg-paper px-2.5 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent">
            <span className="mr-1 text-sm text-ink-faint">$</span>
            <input
              id={targetId}
              inputMode="numeric"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="252,000"
              className="tnum w-full bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink-faint"
            />
            <span className="ml-1 text-sm text-ink-faint">/ yr</span>
          </div>
          <p className="mt-2 text-xs text-ink-faint">Base plus bonus, credited at our published prior — not base alone.</p>
        </div>
      </Block>

      <Block
        n={2}
        title="Your true minimum"
        why="The number below which you genuinely walk away. We ask for it because the verdict at the top of your brief depends on it, and because a minimum you have written down is much harder to talk yourself out of at 6pm on a Friday."
        emphasis
      >
        <div className="rounded-md border border-sim/40 bg-sim-soft/50 p-5 sm:max-w-xl">
          <p className="mb-4 text-sm leading-relaxed text-sim">
            <span className="font-semibold">This number is yours.</span> Offerproof will never invent a
            walk-away line, infer one from your salary history, or nudge this figure once you have set it. We
            hold you to it; we do not choose it.
          </p>
          <label htmlFor={minimumId} className="mb-2 block text-sm font-medium text-ink">
            Minimum recurring cash
          </label>
          <div className="flex max-w-sm items-center rounded-sm border border-rule bg-paper px-2.5 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent">
            <span className="mr-1 text-sm text-ink-faint">$</span>
            <input
              id={minimumId}
              inputMode="numeric"
              value={minimum}
              onChange={(e) => setMinimum(e.target.value)}
              placeholder="242,000"
              aria-invalid={contradiction || undefined}
              className="tnum w-full bg-transparent py-2 text-sm text-ink outline-none placeholder:text-ink-faint"
            />
            <span className="ml-1 text-sm text-ink-faint">/ yr</span>
          </div>

          {contradiction ? (
            <p className="mt-2 text-xs font-medium text-critical">
              Your minimum is above your target. One of the two is wrong, and we will not guess which — a brief
              built on contradictory inputs is worse than no brief.
            </p>
          ) : null}

          <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-sm text-ink-soft">
            <input
              type="checkbox"
              checked={ackMinimum}
              onChange={(e) => setAckMinimum(e.target.checked)}
              className="mt-0.5 accent-[var(--sim)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            <span>I set this number myself, and I understand the brief will treat it as a hard floor.</span>
          </label>
        </div>
      </Block>

      <Block
        n={3}
        title="Your BATNA"
        why="Your best alternative if this falls through. It is the single largest determinant of how hard you can credibly push, and it is the thing recruiters are trying to estimate for the whole conversation. Being honest here does not weaken your brief — it changes which ask we can actually support."
      >
        <div className="rounded-md border border-rule bg-paper-raised p-4">
          <label htmlFor={batnaId} className="mb-2 block text-sm font-medium text-ink">
            What happens if you say no
          </label>
          <textarea
            id={batnaId}
            rows={4}
            value={batna}
            onChange={(e) => setBatna(e.target.value)}
            placeholder="Employed and not under pressure. One other process at second round, no number yet."
            className="w-full rounded-sm border border-rule bg-paper p-3 text-sm leading-relaxed text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          />
          <p className="mt-2 text-xs leading-relaxed text-ink-faint">
            No competing offer is a perfectly normal answer. It is also the most common one, and it does not
            mean you have no leverage — it means your leverage comes from somewhere else.
          </p>
        </div>
      </Block>

      <Block
        n={4}
        title="What you would rather have"
        why="When the base is capped — and it usually is — something has to carry the rest. This ordering decides what. Move the one that matters most to the top."
      >
        <ol className="space-y-2 sm:max-w-2xl">
          {order.map((a, i) => (
            <li key={a} className="flex items-center gap-3 rounded-md border border-rule bg-paper-raised p-4">
              <span className="tnum font-display text-2xl leading-none text-accent">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">{AXIS_LABEL[a]}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{AXIS_NOTE[a]}</p>
              </div>
              <div className="flex shrink-0 flex-col gap-1">
                <ArrowButton dir="up" disabled={i === 0} onClick={() => move(i, -1)} label={`Move ${AXIS_LABEL[a]} up`} />
                <ArrowButton dir="down" disabled={i === order.length - 1} onClick={() => move(i, 1)} label={`Move ${AXIS_LABEL[a]} down`} />
              </div>
            </li>
          ))}
        </ol>
      </Block>

      <Block
        n={5}
        title="Risk posture"
        why="λ is the share of your opening gap you assume the employer will close. It is the only dial in the whole method, it is published, and it is yours to set. A lower λ assumes they concede less — so it opens higher."
      >
        <fieldset className="grid gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:max-w-3xl sm:grid-cols-3">
          <legend className="sr-only">Risk posture</legend>
          {POSTURES.map((p) => {
            const active = posture === p.key;
            return (
              <label
                key={p.key}
                className={`cursor-pointer bg-paper-raised p-5 transition-colors ${
                  active ? "bg-accent-soft" : "hover:bg-paper-sunken"
                } focus-within:outline-2 focus-within:outline-offset-[-2px] focus-within:outline-accent`}
              >
                <input
                  type="radio"
                  name="op-posture"
                  value={p.key}
                  checked={active}
                  onChange={() => setPosture(p.key)}
                  className="sr-only"
                />
                <span className={`block text-sm font-semibold ${active ? "text-accent-ink" : "text-ink"}`}>{p.title}</span>
                <span className={`tnum mt-0.5 block font-mono text-[11px] ${active ? "text-accent-ink" : "text-ink-faint"}`}>
                  λ = {LAMBDA[p.key].toFixed(2)}
                </span>
                <span className={`mt-2 block text-xs leading-relaxed ${active ? "text-accent-ink/90" : "text-ink-soft"}`}>
                  {p.body}
                </span>
              </label>
            );
          })}
        </fieldset>
      </Block>

      <Block
        n={6}
        title="Can one-time cash stand in for recurring?"
        why="If they cannot move base, the residual has to go somewhere. Routing it to a signing bonus gets you the money sooner but it does not compound, so a year-two you is worse off. We will only make that trade if you say we can, and only across a horizon you choose."
      >
        <div className="space-y-4 sm:max-w-2xl">
          <YesNo
            name="op-sub"
            value={substitute}
            onChange={setSubstitute}
            yes="Yes — bridge the gap with one-time cash if base is capped"
            no="No — a recurring shortfall stays a recurring shortfall"
          />
          {substitute === "yes" ? (
            <div className="rounded-md border border-rule bg-paper-raised p-4">
              <label htmlFor={bridgeId} className="mb-1.5 block text-sm font-medium text-ink">
                Bridge horizon
              </label>
              <div className="flex max-w-[10rem] items-center rounded-sm border border-rule bg-paper px-2.5 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent">
                <input
                  id={bridgeId}
                  type="number"
                  min={1}
                  max={4}
                  value={bridgeYears}
                  onChange={(e) => setBridgeYears(e.target.value)}
                  className="tnum w-full bg-transparent py-2 text-sm text-ink outline-none"
                />
                <span className="ml-1 shrink-0 text-sm text-ink-faint">years</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-ink-soft">
                A {bridgeYears || "2"}-year bridge means a {"$"}10,000 recurring shortfall becomes a{" "}
                {"$"}
                {(10_000 * Math.max(1, Number(bridgeYears) || 2)).toLocaleString("en-US")} one-time ask. After
                that the shortfall is simply real.
              </p>
            </div>
          ) : null}
        </div>
      </Block>

      <Block
        n={7}
        title="Are we authorised to stretch the anchor?"
        why="A stretch anchor opens above what the policy alone would produce. It can work. It can also end the conversation, and it is the one choice in this form we will not make on your behalf."
      >
        <div className="sm:max-w-2xl">
          <YesNo
            name="op-stretch"
            value={stretch}
            onChange={setStretch}
            yes="Yes — open above the policy number"
            no="No — the anchor is the policy number and nothing more"
          />
        </div>
      </Block>

      <section className="rounded-lg border border-rule bg-paper-sunken p-6">
        <h2 className="font-display text-xl tracking-tight">What we do with this</h2>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-ink-soft">
          <li>
            — Your target sets the gap. Your posture sets λ. The opening anchor is{" "}
            <code className="rounded-sm bg-paper-raised px-1.5 py-0.5 font-mono text-[12px]">
              offer + gap ÷ {LAMBDA[posture].toFixed(2)}
            </code>
            .
          </li>
          <li>— Your minimum sets the verdict, and nothing else touches it.</li>
          <li>
            — Your ordering decides where the residual goes when base is capped
            {substitute === "no" ? ", and your answer to question 6 means it may go nowhere" : ""}.
          </li>
        </ul>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Link
            href="/demo"
            className="rounded-md bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            See the brief this produces
          </Link>
          <Link
            href="/method"
            className="rounded-md border border-rule px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-paper-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Read the method first
          </Link>
        </div>
        <p className="mt-4 text-xs leading-relaxed text-ink-faint">
          Nothing on this page is stored in this deployment. There is no database attached to it, and we would
          rather say so than show you a submit button that quietly does nothing.
        </p>
      </section>
    </div>
  );
}

function Block({
  n,
  title,
  why,
  children,
  emphasis = false,
}: {
  n: number;
  title: string;
  why: string;
  children: React.ReactNode;
  emphasis?: boolean;
}) {
  return (
    <section className="grid gap-6 lg:grid-cols-[minmax(0,20rem)_1fr]">
      <header>
        <p className="tnum mb-1.5 text-[10px] font-medium uppercase tracking-[0.18em] text-accent">
          {String(n).padStart(2, "0")}
        </p>
        <h2 className={`font-display text-2xl leading-tight tracking-tight ${emphasis ? "text-sim" : ""}`}>{title}</h2>
        <p className="mt-2.5 text-sm leading-relaxed text-ink-soft">{why}</p>
      </header>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function YesNo({
  name,
  value,
  onChange,
  yes,
  no,
}: {
  name: string;
  value: "yes" | "no";
  onChange: (v: "yes" | "no") => void;
  yes: string;
  no: string;
}) {
  return (
    <fieldset className="grid gap-px overflow-hidden rounded-md border border-rule bg-rule sm:grid-cols-2">
      <legend className="sr-only">{name}</legend>
      {(["yes", "no"] as const).map((v) => {
        const active = value === v;
        return (
          <label
            key={v}
            className={`cursor-pointer bg-paper-raised p-4 text-sm transition-colors ${
              active ? "bg-accent-soft text-accent-ink" : "text-ink-soft hover:bg-paper-sunken"
            } focus-within:outline-2 focus-within:outline-offset-[-2px] focus-within:outline-accent`}
          >
            <input
              type="radio"
              name={name}
              value={v}
              checked={active}
              onChange={() => onChange(v)}
              className="sr-only"
            />
            <span className={active ? "font-medium" : ""}>{v === "yes" ? yes : no}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

function ArrowButton({
  dir,
  disabled,
  onClick,
  label,
}: {
  dir: "up" | "down";
  disabled: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="rounded-sm border border-rule px-2 py-1 text-ink-soft transition-colors hover:bg-paper-sunken disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <svg width="10" height="8" viewBox="0 0 10 8" aria-hidden="true">
        <path
          d={dir === "up" ? "M1 6 L5 2 L9 6" : "M1 2 L5 6 L9 2"}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
