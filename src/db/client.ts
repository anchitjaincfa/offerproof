import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;
export type Sql = ReturnType<typeof postgres>;

/**
 * LAZY SINGLETON. Nothing here runs at import time.
 *
 * `next build` renders route modules with no runtime secrets present. A
 * module-level `postgres(process.env.DATABASE_URL!)` throws during that render
 * and takes the whole build down — a failure mode that only appears in CI, on
 * the deploy that matters. Connecting on first use instead means a page that
 * never touches the database never needs the database to exist.
 */
let sqlSingleton: Sql | null = null;
let dbSingleton: Db | null = null;

function connectionString(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. The database is required at request time.");
  }
  return url;
}

export function getSql(): Sql {
  if (sqlSingleton) return sqlSingleton;
  sqlSingleton = postgres(connectionString(), {
    // Serverless: many short-lived instances, each of which must not hoard
    // connections from a pooled Neon endpoint.
    max: Number(process.env.DATABASE_POOL_MAX ?? 4),
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false,
    // bigint columns must arrive as bigint, never as a lossy JS number:
    // 9_007_199_254_740_993 microunits is a real salary in a weak currency.
    types: {
      bigint: postgres.BigInt,
    },
    onnotice: () => {},
  });
  return sqlSingleton;
}

export function getDb(): Db {
  if (dbSingleton) return dbSingleton;
  dbSingleton = drizzle(getSql(), { schema });
  return dbSingleton;
}

/** True when a database is even configured — used by health checks, not by callers. */
export function isDatabaseConfigured(): boolean {
  return typeof process.env.DATABASE_URL === "string" && process.env.DATABASE_URL.length > 0;
}

/**
 * Run a unit of work in one transaction.
 *
 * Deliberately narrow: the callback receives the transaction handle and MUST
 * NOT perform network I/O. Holding a Postgres transaction open across an HTTP
 * call to an email provider pins a connection for the provider's timeout and
 * turns a slow vendor into a database outage.
 */
export async function withTransaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
  return getDb().transaction(async (tx) => fn(tx as unknown as Db));
}

/** Test seam: drop the memoized handles so a suite can swap the env. */
export async function resetDbForTests(): Promise<void> {
  const s = sqlSingleton;
  sqlSingleton = null;
  dbSingleton = null;
  if (s) await s.end({ timeout: 1 });
}
