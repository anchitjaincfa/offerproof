import type { OfferFixture } from "./types";

import { bigtechRsuFixture } from "./bigtech-rsu";
import { messyScanFixture, MESSY_INJECTION_LINE } from "./messy-scan";
import { salesQuotaFixture } from "./sales-quota";
import { seriesbIsoPreferredFixture } from "./seriesb-iso-preferred";

export const OFFER_FIXTURES: readonly OfferFixture[] = [
  bigtechRsuFixture,
  seriesbIsoPreferredFixture,
  salesQuotaFixture,
  messyScanFixture,
];

export function fixtureByKey(key: string): OfferFixture {
  const found = OFFER_FIXTURES.find((f) => f.key === key);
  if (found === undefined) throw new Error(`unknown offer fixture: ${key}`);
  return found;
}

export {
  bigtechRsuFixture,
  seriesbIsoPreferredFixture,
  salesQuotaFixture,
  messyScanFixture,
  MESSY_INJECTION_LINE,
};
export * from "./types";
