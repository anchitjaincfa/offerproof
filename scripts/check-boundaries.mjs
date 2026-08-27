import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = 'src';
const RULES = [
  { from: /^src\/app\/\(customer\)\//,  deny: [/@\/components\/operator/, /@\/app\/\(operator\)/],
    why: 'customer UI must not import operator UI' },
  { from: /^src\/app\/\(demo\)\//,      deny: [/@\/db\/(?!demo)/, /@\/lib\/auth/],
    why: 'demo routes must not reach customer data or auth' },
  { from: /^src\/components\//,          deny: [/@\/db\//, /^postgres$/, /drizzle-orm/],
    why: 'components must consume contracts, never DB types' },
  { from: /^src\/domain\//,              deny: [/@\/db\//, /@\/agents\//, /^next\//],
    why: 'the deterministic domain must stay pure and framework-free' },
];

function walk(d, out = []) {
  for (const e of readdirSync(d)) {
    const p = join(d, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(p)) out.push(p);
  }
  return out;
}

let violations = 0;
for (const file of walk(ROOT)) {
  const rel = relative('.', file).replaceAll('\\', '/');
  const src = readFileSync(file, 'utf8');
  const imports = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1]);
  for (const rule of RULES) {
    if (!rule.from.test(rel)) continue;
    for (const imp of imports) {
      if (rule.deny.some(d => d.test(imp))) {
        console.error(`BOUNDARY: ${rel} imports "${imp}" — ${rule.why}`);
        violations++;
      }
    }
  }
}
if (violations) { console.error(`\n${violations} boundary violation(s)`); process.exit(1); }
console.log('boundaries OK');
