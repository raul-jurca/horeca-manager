import { defineConfig, devices } from "@playwright/test";
const PORT = process.env.E2E_PORT ?? "3000";
const BASE_URL = `http://localhost:${PORT}`;

// POS specs write orders on shared tables, so they run only in the `pos` project, after its setup.
const POS_FILES = /(^|\/)pos([.-][\w-]+)?\.(spec|setup)\.ts$/;

export default defineConfig({
  testDir: ".",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: BASE_URL, trace: "on-first-retry" },
  projects: [
    { name: "desktop", testIgnore: POS_FILES, use: { ...devices["Desktop Chrome"] } },
    // 10" tablet (1280x800), touch. Chromium only: CI installs just Chromium.
    {
      name: "tablet",
      testIgnore: POS_FILES,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
        hasTouch: true,
        isMobile: false,
      },
    },
    // Cleans the "E2E" area tables once (AC 34); only the `pos` project depends on it.
    { name: "pos-setup", testMatch: /pos\.setup\.ts$/ },
    // Not fullyParallel: tests of a file run in order. Each test owns one E2E table, so files
    // sharing the global worker pool never touch the same rows.
    {
      name: "pos",
      testMatch: /(^|\/)pos(-[\w-]+)?\.spec\.ts$/,
      fullyParallel: false,
      dependencies: ["pos-setup"],
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: process.env.CI
      ? `pnpm --filter web exec next build && pnpm --filter web exec next start --port ${PORT}`
      : `pnpm --filter web exec next dev --port ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    cwd: "..",
    // Tenant subdomains (bistro.localhost:<port>) only resolve when ROOT_DOMAIN
    // matches the port the server really listens on.
    env: { ROOT_DOMAIN: `localhost:${PORT}`, DEMO_MODE: "true" },
    timeout: process.env.CI ? 300_000 : 120_000,
  },
});
