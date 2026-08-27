import { defineConfig } from "drizzle-kit";

/**
 * CLI-only. `drizzle-kit` never runs inside the app, so reading the env here is
 * safe — but it still falls back rather than throwing, so a bare `tsc` or an
 * accidental import cannot fail a build over a missing secret.
 */
export default defineConfig({
  schema: "./src/db/schema/index.ts",
  out: "./drizzle",
  dialect: "postgresql",
  schemaFilter: ["offerproof"],
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://localhost:5432/offerproof",
  },
  strict: true,
  verbose: true,
});
