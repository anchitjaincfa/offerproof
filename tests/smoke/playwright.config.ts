import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  timeout: 45_000,
  use: { baseURL: process.env.URL, ignoreHTTPSErrors: true },
  reporter: [["list"]],
});
