import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  webServer: {
    command: "node e2e/server.mjs",
    url: "http://127.0.0.1:4317/react",
    reuseExistingServer: !process.env.CI,
    timeout: 20_000,
  },
});
