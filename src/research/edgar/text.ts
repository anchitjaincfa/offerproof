/**
 * Deterministic HTML -> plain text normalization.
 *
 * Passage offsets index into the OUTPUT of this function, so it must be a pure,
 * stable function of its input: the same filing bytes always produce the same
 * string, and therefore the same contentSha256 and the same offsets, on every
 * machine and every run.
 */
export function htmlToPlainText(html: string): string {
  let t = html;
  t = t.replace(/<!--[\s\S]*?-->/g, " ");
  t = t.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ");
  t = t.replace(/<br\s*\/?>/gi, "\n");
  t = t.replace(/<\/(p|div|tr|td|th|h[1-6]|li|table|section)>/gi, "\n");
  t = t.replace(/<[^>]+>/g, " ");
  t = decodeEntities(t);
  t = t.replace(/[\u00a0\u2007\u202f\u200b]/g, " ");
  t = t.replace(/\r\n?/g, "\n");
  t = t.replace(/[ \t]+/g, " ");
  t = t.replace(/\n[ \t]*/g, "\n");
  t = t.replace(/[ \t]*\n/g, "\n");
  t = t.replace(/\n{2,}/g, "\n");
  return t.trim();
}

const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  reg: "®",
  trade: "™",
  copy: "©",
  sect: "§",
  bull: "•",
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const cp = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 ? String.fromCodePoint(cp) : whole;
    }
    if (body.startsWith("#")) {
      const cp = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 ? String.fromCodePoint(cp) : whole;
    }
    const named = NAMED[body.toLowerCase()];
    return named ?? whole;
  });
}

const ABBREVIATIONS = [
  "Mr.", "Mrs.", "Ms.", "Dr.", "Inc.", "Corp.", "Co.", "Ltd.", "L.P.", "LLC.",
  "No.", "U.S.", "St.", "Jr.", "Sr.", "vs.", "approx.",
];

/** `index` is the position of the "." being considered as a sentence end. */
function endsWithAbbreviation(text: string, index: number): boolean {
  const window = text.slice(Math.max(0, index - 12), index + 1);
  if (ABBREVIATIONS.some((a) => window.endsWith(a))) return true;
  // A lone capital before the period is a middle initial — "David A. Zinsner" —
  // not the end of a sentence. Without this, an officer's name gets cut in half
  // and the quoted passage stops looking like the filing.
  return /(?:^|[\s("'\u2018\u201c])[A-Z]\.$/.test(window);
}

/**
 * Expand a match to the sentence (or line) that contains it, so the quoted span
 * reads as a complete statement rather than a fragment engineered to mislead.
 */
export function sentenceSpan(
  content: string,
  matchStart: number,
  matchEnd: number,
  maxChars = 900,
): { start: number; end: number } {
  let start = matchStart;
  const floor = Math.max(0, matchStart - maxChars);
  while (start > floor) {
    const ch = content[start - 1];
    if (ch === "\n") break;
    if (ch === " " && content[start - 2] === "." && !endsWithAbbreviation(content, start - 2)) break;
    start -= 1;
  }
  while (start < matchStart && (content[start] === " " || content[start] === "\n")) start += 1;

  let end = matchEnd;
  const ceil = Math.min(content.length, matchEnd + maxChars);
  while (end < ceil) {
    const ch = content[end];
    if (ch === "\n") break;
    if (ch === "." && (end + 1 >= content.length || content[end + 1] === " " || content[end + 1] === "\n")) {
      if (!endsWithAbbreviation(content, end)) {
        end += 1;
        break;
      }
    }
    end += 1;
  }
  if (end <= start) end = Math.min(content.length, matchEnd);
  return { start, end };
}
