import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";

const ROOT = "src";

/**
 * Import extraction covers static imports, side-effect imports, re-exports,
 * dynamic import() and require(). A regex over `from "..."` alone misses
 * `import "@/db/client"` and `await import("../../db")`, both of which are
 * real ways to cross a boundary.
 */
function extractImports(src) {
  const specs = [];
  const patterns = [
    /\bfrom\s*['"]([^'"]+)['"]/g,          // import x from "y" / export * from "y"
    /\bimport\s*['"]([^'"]+)['"]/g,        // import "y"  (side effect)
    /\bimport\s*\(\s*['"]([^'"]+)['"]/g,   // await import("y")
    /\brequire\s*\(\s*['"]([^'"]+)['"]/g,  // require("y")
  ];
  for (const re of patterns) for (const m of src.matchAll(re)) specs.push(m[1]);
  return specs;
}

/** Resolve a specifier to a repo-relative path so relative imports are checked too. */
function resolveSpec(spec, fromFile) {
  if (spec.startsWith("@/")) return "src/" + spec.slice(2);
  if (spec.startsWith(".")) {
    return relative(".", resolve(dirname(fromFile), spec)).replaceAll("\\", "/");
  }
  return spec; // bare package specifier
}

const RULES = [
  {
    from: /^src\/app\/\(customer\)\//,
    deny: [/^src\/components\/operator(\/|$)/, /^src\/app\/\(operator\)(\/|$)/],
    why: "customer UI must not import operator UI",
  },
  {
    from: /^src\/app\/\(demo\)\//,
    deny: [/^src\/db(\/|$)/, /^src\/lib\/auth(\/|$)/],
    why: "demo routes must not reach customer data or auth",
  },
  {
    from: /^src\/components\//,
    deny: [/^src\/db(\/|$)/, /^postgres$/, /^drizzle-orm/],
    why: "components must consume contracts, never DB types",
  },
  {
    from: /^src\/domain\//,
    deny: [
      /^src\/db(\/|$)/, /^src\/agents(\/|$)/, /^next(\/|$)/, /^react(\/|$)/,
      /^postgres$/, /^drizzle-orm/, /^resend$/, /^ai$/,
      /^node:fs/, /^node:net/, /^node:http/, /^fs$/,
    ],
    why: "the deterministic domain must stay pure: no I/O, no framework, no agents",
  },
];

/** The domain must also be deterministic — no clock, no randomness, no env. */
const DOMAIN_NONDETERMINISM = [
  { re: /\bDate\.now\s*\(/, why: "Date.now() — pass a timestamp in instead" },
  { re: /\bnew\s+Date\s*\(\s*\)/, why: "new Date() with no argument — pass a timestamp in" },
  { re: /\bMath\.random\s*\(/, why: "Math.random() — the domain must be reproducible" },
  { re: /\bprocess\.env\b/, why: "process.env — configuration belongs to the caller" },
];

function walk(d, out = []) {
  for (const e of readdirSync(d)) {
    const p = join(d, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(p)) out.push(p);
  }
  return out;
}

let violations = 0;
for (const file of walk(ROOT)) {
  const rel = relative(".", file).replaceAll("\\", "/");
  const raw = readFileSync(file, "utf8");
  // Strip comments so a path mentioned in prose is not treated as an import.
  const src = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

  for (const rule of RULES) {
    if (!rule.from.test(rel)) continue;
    for (const spec of extractImports(src)) {
      const resolved = resolveSpec(spec, rel);
      if (rule.deny.some((d) => d.test(resolved))) {
        console.error(`BOUNDARY: ${rel} imports "${spec}" (-> ${resolved}) — ${rule.why}`);
        violations++;
      }
    }
  }

  if (/^src\/domain\//.test(rel) && !/\.test\.tsx?$/.test(rel)) {
    for (const { re, why } of DOMAIN_NONDETERMINISM) {
      if (re.test(src)) {
        console.error(`PURITY: ${rel} uses ${why}`);
        violations++;
      }
    }
  }
}

if (violations) {
  console.error(`\n${violations} boundary violation(s)`);
  process.exit(1);
}
console.log("boundaries OK");
