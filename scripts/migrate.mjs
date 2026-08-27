/**
 * Apply committed migrations to Postgres.
 *
 * Runs ONLY from CI against a direct (unpooled) connection, under a Postgres
 * advisory lock so two concurrent runs cannot interleave DDL. Migrations are
 * generated and reviewed as SQL first; this never introspects or auto-diffs.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";

const LOCK_KEY = 0x0ffe4;
const DIR = "drizzle";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error("migrate: DATABASE_URL_UNPOOLED (or DATABASE_URL) is required");
  process.exit(1);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });

try {
  await sql`SELECT pg_advisory_lock(${LOCK_KEY})`;

  await sql.unsafe(`CREATE SCHEMA IF NOT EXISTS offerproof`);
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS offerproof.__migrations (
      name        text PRIMARY KEY,
      checksum    text NOT NULL,
      applied_at  timestamptz NOT NULL DEFAULT now()
    )
  `);

  const files = (await readdir(DIR)).filter((f) => f.endsWith(".sql")).sort();
  const applied = new Map(
    (await sql`SELECT name, checksum FROM offerproof.__migrations`).map((r) => [r.name, r.checksum]),
  );

  for (const name of files) {
    const body = await readFile(join(DIR, name), "utf8");
    const checksum = await digest(body);

    const prior = applied.get(name);
    if (prior) {
      if (prior !== checksum) {
        // A committed migration that changed after being applied means the code
        // and the database no longer agree about history. Fail loudly.
        console.error(`migrate: ${name} was modified after it was applied`);
        console.error(`  applied checksum ${prior}, file checksum ${checksum}`);
        process.exit(1);
      }
      console.log(`migrate: ${name} already applied`);
      continue;
    }

    console.log(`migrate: applying ${name} (${body.length} bytes)`);
    await sql.begin(async (tx) => {
      await tx.unsafe(`SET LOCAL search_path TO offerproof, public`);
      await tx.unsafe(body);
      await tx`INSERT INTO offerproof.__migrations (name, checksum) VALUES (${name}, ${checksum})`;
    });
    console.log(`migrate: applied ${name}`);
  }

  const [{ count }] = await sql`
    SELECT count(*)::int AS count
    FROM information_schema.tables
    WHERE table_schema = 'offerproof'
  `;
  console.log(`migrate: offerproof schema now has ${count} tables`);
} finally {
  await sql`SELECT pg_advisory_unlock(${LOCK_KEY})`.catch(() => {});
  await sql.end({ timeout: 5 });
}

async function digest(text) {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(text).digest("hex");
}
