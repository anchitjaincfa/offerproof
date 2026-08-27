import type { EquityTerms, ParsedOffer } from "@/contracts/offer";
import { component } from "./normalize";

/**
 * Test/demo fixtures live in the domain so that every stream builds offers the
 * same way. They are pure data; nothing here touches IO.
 */
export function makeOffer(overrides: Partial<ParsedOffer> = {}): ParsedOffer {
  return {
    employerName: "Northwind Systems",
    roleTitle: "Staff Software Engineer",
    level: "L5",
    locationLabel: "Seattle, WA",
    workMode: "hybrid",
    currency: "USD",
    components: [component("base_salary", 200_000), component("target_bonus", null, 0.15)],
    equity: null,
    startDate: null,
    deadlineAt: null,
    jurisdiction: "WA",
    ...overrides,
  };
}

export function makeEquity(overrides: Partial<EquityTerms> = {}): EquityTerms {
  return {
    instrument: "RSU",
    units: 10_000,
    strike: null,
    quotedValue: null,
    quotedBasis: null,
    vesting: { totalMonths: 48, cliffMonths: 12, backloaded: false, acceleration: "double_trigger" },
    ...overrides,
  };
}
