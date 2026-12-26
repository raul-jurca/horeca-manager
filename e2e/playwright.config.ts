import { defineConfig, devices } from "@playwright/test";
const PORT = process.env.E2E_PORT ?? "3000";
const BASE_URL = `http://localhost:${PORT}`;

// POS specs write orders on shared tables, so they run only in the `pos` project, after its setup.
const POS_FILES = /(^|\/)(pos([.-][\w-]+)?|offline-orders)\.(spec|setup)\.ts$/;
// The demo plan switch changes bistro's plan, and the sample floor guard checks the end state, so they run
// alone after everything else (a deliberate deviation from the spec's wording: bistro staff specs stay in
// `desktop`/`tablet`/`pos`, all of which assume Full, and nothing changes the plan until they have finished) (projects `demo-switch`, then `sample-floor-guard`).
// Platform admin specs change e2e-format's currency: only the `admin` project (own setup and teardown) runs them.
const ADMIN_FILES = /(^|\/)admin(\.[\w-]+)?\.(spec|setup|teardown)\.ts$/;
// Reservation specs (spec 004) book on the Barul Vechi fixture and clean up after themselves. One worker per project
// (desktop, then tablet viewport), so two of them never book at once; they run alongside the other projects, on
// tables no other spec uses (Sala mare 4, 6 and 7, and G5).
// `rate-limits.spec.ts` books on the same fixture (spec 007), so it joins them.
const RESERVATIONS_FILES = /(^|\/)(reservations([.-][\w-]+)?|rate-limits)\.spec\.ts$/;
// Queue specs (spec 005) run on e2e-queue, which only they use (and read barul-vechi's two groups): one worker per
// project, desktop and then the 10" tablet, so two of them never change the queue at once.
// The PWA spec (spec 007) also makes guest queue places on e2e-queue (the guest manifest), so it runs with them.
// The "To resolve" inbox specs (spec 008c) use e2e-queue's tables and staff too, so they join them.
const QUEUE_FILES = /(^|\/)(queue([.-][\w-]+)?|pwa|requests([.-][\w-]+)?)\.spec\.ts$/;
const LAST_FILES = /(demo-switch|sample-floor-guard)\.spec\.ts$|sample-floor\.setup\.ts$/;

export default defineConfig({
  testDir: ".",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: BASE_URL, trace: "on-first-retry" },
  projects: [
    {
      name: "desktop",
      testIgnore: [POS_FILES, LAST_FILES, ADMIN_FILES, RESERVATIONS_FILES, QUEUE_FILES],
      dependencies: ["sample-floor-setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    // 10" tablet (1280x800), touch. Chromium only: CI installs just Chromium.
    {
      name: "tablet",
      testIgnore: [POS_FILES, LAST_FILES, ADMIN_FILES, RESERVATIONS_FILES, QUEUE_FILES],
      dependencies: ["sample-floor-setup"],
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
      testMatch: /(^|\/)(pos(-[\w-]+)?|offline-orders)\.spec\.ts$/,
      fullyParallel: false,
      dependencies: ["pos-setup", "sample-floor-setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Resets e2e-format to RON before the `admin` project and again after it (teardown).
    { name: "admin-setup", testMatch: /admin\.setup\.ts$/, teardown: "admin-teardown" },
    { name: "admin-teardown", testMatch: /admin\.teardown\.ts$/ },
    // Platform admin (spec 009). Not fullyParallel: the tests of a file run in order, but the files run
    // concurrently. Only admin.spec.ts changes e2e-format; the others use it read-only. No other project uses it.
    {
      name: "admin",
      testMatch: /admin(\.[\w-]+)?\.spec\.ts$/,
      fullyParallel: false,
      dependencies: ["admin-setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    // The billing and deactivation specs (spec 009 amendment 3) again on the 10" tablet. They own their `run-` restaurants
    // and never touch e2e-format, so they only wait for the desktop run (the same names would not clash, but the
    // 30-second tenant cache of the proxy makes two runs of the deactivation spec slower together).
    {
      name: "admin-tablet",
      testMatch: /admin\.(billing|deactivation)\.spec\.ts$/,
      fullyParallel: false,
      dependencies: ["admin"],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
        hasTouch: true,
        isMobile: false,
      },
    },
    // Reservations (spec 004): one worker, desktop and then the 10" tablet, so the two never book at once.
    {
      name: "reservations",
      testMatch: RESERVATIONS_FILES,
      fullyParallel: false,
      workers: 1,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "reservations-tablet",
      testMatch: RESERVATIONS_FILES,
      fullyParallel: false,
      workers: 1,
      dependencies: ["reservations"],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
        hasTouch: true,
        isMobile: false,
      },
    },
    // Queue (spec 005): one worker, desktop and then the 10" tablet.
    {
      name: "queue",
      testMatch: QUEUE_FILES,
      fullyParallel: false,
      workers: 1,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "queue-tablet",
      testMatch: QUEUE_FILES,
      fullyParallel: false,
      workers: 1,
      dependencies: ["queue"],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
        hasTouch: true,
        isMobile: false,
      },
    },
    // Records the demo tenant's sample orders before anything runs.
    { name: "sample-floor-setup", testMatch: /sample-floor\.setup\.ts$/ },
    // The demo plan switch: one worker, after every other project, restores Full.
    {
      name: "demo-switch",
      testMatch: /demo-switch\.spec\.ts$/,
      fullyParallel: false,
      workers: 1,
      dependencies: ["desktop", "tablet", "pos", "reservations-tablet", "queue-tablet"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Last: the sample orders are unchanged.
    {
      name: "sample-floor-guard",
      testMatch: /sample-floor-guard\.spec\.ts$/,
      dependencies: ["demo-switch"],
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
    // MAILPIT_URL turns on the Mailpit branch of the email adapter (spec 007 AC 18): booking emails of real tenants
    // go to the local mail catcher that Supabase starts, so legal.spec.ts can read one. The demo stays held.
    env: { ROOT_DOMAIN: `localhost:${PORT}`, MAILPIT_URL: "http://127.0.0.1:54324" },
    timeout: process.env.CI ? 300_000 : 120_000,
  },
});
