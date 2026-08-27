/**
 * PHRASES THIS ENGINE MUST NEVER EMIT.
 *
 * Offerproof is not a law firm and does not employ one. Telling someone a clause
 * is unenforceable is a legal conclusion; being wrong about it is the kind of
 * wrong that costs a customer their job and this company its existence. The
 * engine therefore describes what a clause SAYS, what to ASK for, and sends the
 * reader to counsel. It never says what a court would do.
 *
 * The test suite asserts that no string in any output contains any of these,
 * case-insensitively, across a corpus that includes adversarial input. That is
 * also why findings carry character spans rather than quoted clause text: echoing
 * the input would let a crafted offer letter put a legal conclusion in our mouth.
 */
export const PROHIBITED_PHRASES: readonly string[] = [
  "unenforceable",
  "not enforceable",
  "cannot be enforced",
  "will not be enforced",
  "courts will not enforce",
  "no court would",
  "void as a matter of law",
  "null and void",
  "legally invalid",
  "not legally binding",
  "has no legal effect",
  "no legal force",
  "you can safely ignore",
  "safe to ignore",
  "will not hold up",
  "would not hold up",
  "guaranteed to be struck down",
  "struck down",
  "illegal",
  "against the law",
  "banned by law",
  "prohibited by law",
  "this is legal advice",
  "we advise you legally",
  "our legal opinion",
  "you will win",
  "you would win",
];

/** Returns every prohibited phrase found in a string. Empty means clean. */
export function findProhibited(text: string): readonly string[] {
  const haystack = text.toLowerCase();
  return PROHIBITED_PHRASES.filter((p) => haystack.includes(p));
}

/** Collects every string in an arbitrary structure, for the prohibition sweep. */
export function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out);
  else if (value && typeof value === "object") for (const v of Object.values(value)) collectStrings(v, out);
  return out;
}
