/** US state and territory codes, for jurisdiction inference from a location line. */

export const STATE_CODES: Readonly<Record<string, string>> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA",
  colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA",
  hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS",
  missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV",
  "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY",
  "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK",
  oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC",
  "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI",
  wyoming: "WY", "district of columbia": "DC", "puerto rico": "PR",
};

const VALID_CODES: ReadonlySet<string> = new Set(Object.values(STATE_CODES));

/** Normalize a state name or code to its two-letter code, or null. */
export function toStateCode(raw: string): string | null {
  const trimmed = raw.trim().replace(/\.$/, "");
  if (trimmed.length === 2 && VALID_CODES.has(trimmed.toUpperCase())) {
    return trimmed.toUpperCase();
  }
  return STATE_CODES[trimmed.toLowerCase()] ?? null;
}

/** ISO 3166-2 style jurisdiction key, e.g. "US-CA". */
export function jurisdictionFor(stateCode: string): string {
  return `US-${stateCode}`;
}

/** Alternation source matching a state name or code, for embedding in patterns. */
export const STATE_PATTERN_SOURCE = [
  ...Object.keys(STATE_CODES).map((n) => n.replace(/ /g, "\\s+")),
  ...VALID_CODES,
].join("|");
