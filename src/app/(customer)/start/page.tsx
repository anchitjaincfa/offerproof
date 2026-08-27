import type { Metadata } from "next";
import { IntakeForm, type IntakeExample } from "@/components/customer/IntakeForm";
import { Shell } from "@/components/customer/Shell";

export const metadata: Metadata = {
  title: "Send us the offer",
  description: "Paste the offer. Every field we read back is yours to correct, and shows where it came from.",
};

const EXAMPLE: IntakeExample = {
  employerName: "Peloton Interactive, Inc.",
  roleTitle: "Staff Software Engineer",
  locationLabel: "New York, NY",
  baseSalary: "205,000",
  bonusPct: "15",
  signingBonus: "15,000",
  equityUnits: "30,000",
  equityPrice: "8.12",
  vestingMonths: "48",
  cliffMonths: "12",
  startDate: "2026-10-05",
  deadlineLocal: "2026-09-02T17:00",
  letterText: `Dear Dana,

We are delighted to offer you the position of Staff Software Engineer, reporting to the
Director of Platform Engineering, based in our New York office on a hybrid schedule.

Your annual base salary will be $205,000, paid semi-monthly. You will be eligible to
participate in the annual bonus plan with a target of 15% of base salary. Bonus payments
are discretionary and depend on both company and individual performance.

You will receive a one-time signing bonus of $15,000, payable with your first regular
paycheck and repayable in full should you resign within twelve months of your start date.

Subject to approval, you will be granted 30,000 restricted stock units, vesting over four
years with a one-year cliff.

We would appreciate your response by September 2, 2026.`,
};

export default function StartPage() {
  return (
    <Shell step={{ n: 1, of: 3, label: "The offer" }}>
      <main className="mx-auto max-w-5xl px-6 pb-20">
        <header className="border-b border-rule py-10">
          <p className="mb-3 text-xs font-medium uppercase tracking-[0.18em] text-accent">Intake</p>
          <h1 className="font-display text-4xl leading-[1.08] tracking-tight sm:text-5xl">
            Send us the offer.
            <br />
            Correct anything we read wrong.
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-ink-soft">
            Nothing is computed until you have signed off on the inputs. Every field carries where its value
            came from and how sure we are, and anything we could not read stays blank rather than becoming a
            plausible guess you would not think to check.
          </p>
        </header>

        <div className="py-12">
          <IntakeForm example={EXAMPLE} />
        </div>
      </main>
    </Shell>
  );
}
