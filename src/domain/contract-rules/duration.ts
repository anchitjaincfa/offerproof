const WORD_NUMBERS: Readonly<Record<string, number>> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, eighteen: 18, twenty: 20, "twenty-four": 24,
  "twenty four": 24, thirty: 30, "thirty-six": 36, "thirty six": 36, ninety: 90,
};

const UNIT_DAYS: Readonly<Record<string, number>> = {
  day: 1, days: 1, week: 7, weeks: 7, month: 30, months: 30, year: 365, years: 365,
};
const UNIT_MONTHS: Readonly<Record<string, number>> = {
  day: 1 / 30, days: 1 / 30, week: 7 / 30, weeks: 7 / 30,
  month: 1, months: 1, year: 12, years: 12,
};

const DURATION_RE =
  /\b(\d{1,4}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|eighteen|twenty[- ]four|twenty|thirty[- ]six|thirty|ninety)[-\s]*(day|days|week|weeks|month|months|year|years)\b/gi;

export interface Durations {
  readonly maxDays: number | null;
  readonly maxMonths: number | null;
}

/**
 * Longest duration stated anywhere in a clause.
 *
 * A non-compete's severity turns on its term and a clawback's on whether one was
 * stated at all, so "no duration found" is a meaningful answer and is returned as
 * null rather than as zero.
 */
export function extractDurations(text: string): Durations {
  let maxDays: number | null = null;
  let maxMonths: number | null = null;
  const re = new RegExp(DURATION_RE.source, "gi");
  for (const m of text.matchAll(re)) {
    const rawCount = m[1]!.toLowerCase();
    const count = /^\d+$/.test(rawCount) ? Number(rawCount) : WORD_NUMBERS[rawCount.replace(/[-\s]+/, "-")];
    if (count === undefined || !Number.isFinite(count)) continue;
    const unit = m[2]!.toLowerCase();
    const days = count * (UNIT_DAYS[unit] ?? 0);
    const months = count * (UNIT_MONTHS[unit] ?? 0);
    if (maxDays === null || days > maxDays) maxDays = days;
    if (maxMonths === null || months > maxMonths) maxMonths = months;
  }
  return { maxDays, maxMonths };
}
