import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL: process.env.FINWISE_E2E_URL ?? "http://127.0.0.1:8000",
    channel: process.env.FINWISE_BROWSER_CHANNEL as
      | "chrome"
      | "msedge"
      | undefined,
    trace: "retain-on-failure",
  },
});
