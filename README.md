# Offerproof

**Pressure-test the offer before you sign.**

A 48-hour job-offer review and negotiation service for professionals earning $100K+.
Offerproof reads the offer, researches the employer against public records, and produces
an exact counteroffer with the reasoning shown — reviewed and approved by a human before
it reaches the customer.

**Live:** https://offerproof.vercel.app

| | |
|---|---|
| Worked example | [/demo](https://offerproof.vercel.app/demo) |
| How the number is produced | [/method](https://offerproof.vercel.app/method) |
| Intake | [/start](https://offerproof.vercel.app/start) · [/leverage](https://offerproof.vercel.app/leverage) |
| Operator console | [/ops](https://offerproof.vercel.app/ops) |

---

## The wedge

The market is barbelled and hollow in the middle. On one end, sub-$79/mo AI script tools
that will confidently write an email built on nothing. On the other, excellent human
practices charging $2,250–$11,000 — most of which won't take you under $130K, or under $400K.

Nothing sits at $299, and **no competitor combines compensation benchmarking + employer
financial-risk signals + negotiation execution.** The employer half runs on free public
records (SEC EDGAR, state WARN filings) that boutique coaching practices have no structural
reason to systematize. That asymmetry is the wedge.

The defensible asset is the **outcome ledger** — offer in, counter sent, what the employer
actually conceded — which turns the concession factor λ from a policy prior into an
estimated parameter per employer × role × level.

## The number

The core promise is "an exact counteroffer." Producing one honestly means running on
**three separate axes** that are never silently summed:

| Axis | Unit | Contains |
|---|---|---|
| **A** Recurring cash | $/yr | base + fixed recurring + `base × bonus% × attainment` |
| **B** One-time cash | $ pool | sign-on, relocation, guaranteed first-year bonus, buyout |
| **C** Equity | units + terms | grant, refresh, vesting, acceleration |

```
target_gap          = max(T − offer, 0)        # never negative → never a pay cut
opening_improvement = target_gap / λ
ask                 = offer + opening_improvement, allocated A → B → C
```

**The unit rule.** A disclosed employer ceiling is a *base salary* number; the ask is
*expected recurring cash*. Comparing them directly is wrong, so ceilings are lifted into
the recurring domain using the **new** employer's bonus mechanics before any comparison,
and asks are pushed back down to a requestable base the same way.

λ is presented as three named policies — Assertive 0.35 / Balanced 0.50 / Conservative 0.65 —
never as a forecast. **There is no "expected settlement" figure**: with no outcome data,
that would be an unsupportable claim about employer behaviour. *Evidence confidence* and
*policy aggressiveness* are two separate scores and are never merged.

Every number is computed in plain, unit-tested TypeScript. Money is an integer count of
micros (`bigint`), never a float. The LLM narrates numbers; it never computes them.

## Honest mode

There is no model key in this deployment. That is a design position, not a gap: the
deterministic engine and the public-record evidence path (SEC EDGAR needs no key) do all
the real work, and LLM narration is an optional layer that activates only if a key appears.
`/api/health/config` reports `"mode":"deterministic"`.

Public filings establish what happened at a company; they rarely establish what it will pay
for a given role, level and location. Where an axis lacks compensation evidence, the product
says so and labels the ask preference-derived rather than market-backed.

## What the code refuses to do

- **Render a claim without a citation.** A finding with no supporting passage does not appear.
- **Ship a fabricated quote.** A citation whose text doesn't byte-match its snapshot fails
  delivery entirely. A passage that cannot be anchored to an immutable snapshot fails too —
  the gate fails *closed*.
- **State a legal conclusion.** Never "this clause is unenforceable"; only "clauses of this
  type are frequently challenged in <state>; have counsel review."
- **Draw a conclusion about an employer.** "Restructuring charge disclosed in the Q2 10-Q",
  never "this company is unstable."
- **Invent a walk-away line.** That number is the user's; the product only holds them to it.
- **Let demo data reach the benchmark.** Prevented by a Postgres `CHECK` plus a composite
  foreign key, not a `WHERE` filter.

## Verified evidence

The demo's employer evidence is real and was checked character-for-character against live
EDGAR. That pass found a quoted risk-factor sentence appearing in **no** filing, a CEO
departure attributed to the wrong 8-K, and BLS wage figures wrong for two releases — all
corrected against real accession numbers. `VERIFICATION_LOG` in `src/demo/fixture.ts` is
the audit trail.

## Stack

Next.js 16 · React 19 · TypeScript 5.9 · Tailwind v4 · Neon Postgres + Drizzle · Vercel.
Opaque database-backed sessions (no JWT). A fenced job machine using
`FOR UPDATE SKIP LOCKED` and `clock_timestamp()`, with a transactional outbox for every
side effect.

## Development

```bash
npm ci
npm run dev
npm run typecheck && npm run lint && npm run test && npm run boundaries
```

CI runs six independent lanes — `next build` no longer runs lint, so folding them together
would silently skip it. A preview lane deploys and asserts a *computed style* on the live
page, because a Tailwind v3 config in a v4 project builds green and renders unstyled.
`probes.yml` passes only when four deliberate breakages each fail in the correct stage.

Migrations are generated as reviewed SQL and applied by `migrate.yml` under a Postgres
advisory lock. Never `drizzle-kit push`.

## Status

A pilot. It provides compensation research and negotiation coaching. It is not legal, tax
or financial advice, it is not a law firm, and it does not independently determine what an
offer is worth — it calculates a scenario from the inputs and disclosed assumptions shown
on each page.
