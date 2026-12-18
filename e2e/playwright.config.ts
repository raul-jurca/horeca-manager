import { defineConfig, devices } from "@playwright/test";
const PORT = process.env.E2E_PORT ?? "3000";
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: ".",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: BASE_URL, trace: "on-first-retry" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    // 10" tablet (1280x800), touch. Chromium only: CI installs just Chromium.
    {
      name: "tablet",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
        hasTouch: true,
        isMobile: false,
      },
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
