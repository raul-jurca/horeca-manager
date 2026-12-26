import { expect } from "@playwright/test";
import { test } from "./support/test";
import {
  FORMAT_SLUG,
  FORMAT_TENANT_ID,
  OWNER_EMAIL,
  adminSignIn,
  resetFormatTenant,
} from "./admin-support";
import { emailLogin } from "./helpers";
import { currentMonthStart, insertUsageSnapshot, removeUsageSnapshots } from "./usage-support";

// Spec 009 amendment 3, AC 14 to 17. Read-only on e2e-format (a closed RON order, spec 009 AC 12), plus one snapshot
// row for a made-up restaurant that is removed again. The `admin` project resets e2e-format before and after it.

const USAGE = `/admin/tenants/${FORMAT_TENANT_ID}/usage`;

const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 800 }, hasTouch: false },
  tablet: { viewport: { width: 1280, height: 800 }, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true },
} as const;

for (const [name, device] of Object.entries(VIEWPORTS)) {
  test.describe(`usage on ${name}`, () => {
    test.use(device);
    test.beforeEach(resetFormatTenant);

    test("the Usage page shows the counts and a RON revenue line, for 7, 30 and 90 days", async ({
      page,
    }) => {
      await adminSignIn(page, `${USAGE}?days=30`);
      await expect(page).toHaveURL(new RegExp(`${USAGE}\\?days=30$`));
      await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E Format");

      const value = (term: string) =>
        page.locator("main:visible dt", { hasText: new RegExp(`^${term}$`) }).locator("+ dd");
      const orders = Number(await value("Closed orders").innerText());
      expect(orders).toBeGreaterThanOrEqual(1);
      await expect(value("Revenue").getByRole("listitem").filter({ hasText: /RON$/ })).toHaveCount(
        1,
      );
      await expect(value("Active staff")).toHaveText(/^\d+ of \d+$|^\d+ \(no limit\)$/);
      await expect(value("Menu items")).toHaveText(/^\d+$/);
      await expect(value("Tables")).toHaveText(/^\d+$/);
      await expect(value("Status")).toHaveText("Active");

      for (const days of [7, 90]) {
        await page.getByRole("link", { name: `${days} days`, exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`days=${days}$`));
        await expect(page.getByRole("link", { name: `${days} days`, exact: true })).toHaveAttribute(
          "aria-current",
          "page",
        );
        // the closed order is from today, so it is inside every window
        expect(Number(await value("Closed orders").innerText())).toBeGreaterThanOrEqual(1);
      }
    });

    test("an unusable ?days= falls back to 30 days; an unknown restaurant shows not found", async ({
      page,
    }) => {
      await adminSignIn(page, `${USAGE}?days=45`);
      await expect(page.getByRole("link", { name: "30 days", exact: true })).toHaveAttribute(
        "aria-current",
        "page",
      );
      // The page streams behind its loading shell, so the status is already 200: check the not-found page instead.
      await page.goto("/admin/tenants/00000000-0000-0000-0000-000000000000/usage");
      await expect(page.getByRole("heading", { name: "Restaurant not found" })).toBeVisible();
    });

    test("the overview lists counts, totals and the two rankings without the demo", async ({
      page,
    }) => {
      await adminSignIn(page);
      const overview = page.getByTestId("platform-overview");
      await expect(overview.getByRole("heading", { name: "Platform overview" })).toBeVisible();
      for (const label of ["Restaurants", "Active", "Deactivated", "Complimentary", "Overdue"]) {
        await expect(overview.locator("dt", { hasText: new RegExp(`^${label}$`) })).toBeVisible();
      }
      await expect(overview.getByTestId("overview-revenue")).toContainText("RON");

      const most = page.getByTestId("ranking-most");
      const least = page.getByTestId("ranking-least");
      await expect(most.getByRole("heading", { name: "Most active" })).toBeVisible();
      await expect(least.getByRole("heading", { name: "Least active" })).toBeVisible();
      expect(await most.getByRole("link").count()).toBeGreaterThanOrEqual(1);
      expect(await most.getByRole("link").count()).toBeLessThanOrEqual(5);
      expect(await least.getByRole("link").count()).toBeLessThanOrEqual(5);
      // the demo restaurant is left out of both rankings
      await expect(page.getByTestId("ranking-most-bistro")).toHaveCount(0);
      await expect(page.getByTestId("ranking-least-bistro")).toHaveCount(0);

      // a ranked row opens that restaurant's Usage page
      await most.getByRole("link").first().click();
      await expect(page).toHaveURL(/\/admin\/tenants\/[0-9a-f-]{36}\/usage$/);
      await expect(
        page
          .getByRole("navigation", { name: "Restaurant sections" })
          .getByRole("link", { name: "Usage" }),
      ).toHaveAttribute("aria-current", "page");
    });

    test("the restaurant list never makes the page wider than the screen (#229)", async ({
      page,
    }) => {
      await adminSignIn(page);
      await expect(page.getByRole("heading", { level: 1, name: "Restaurants" })).toBeVisible();
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(device.viewport.width);
    });

    test("the Last 12 months table shows a month from the nightly snapshots", async ({ page }) => {
      insertUsageSnapshot();
      try {
        await adminSignIn(page);
        const row = page.getByTestId(`history-${currentMonthStart()}`);
        await expect(row).toBeVisible();
        await expect(row).toContainText("1,234.56\u00a0CHF");
        await expect(page.getByText("No history yet")).toHaveCount(0);
      } finally {
        removeUsageSnapshots();
      }
    });
  });
}

test.describe("usage access", () => {
  test("a tenant owner gets 403 on a Usage page", async ({ page }) => {
    await emailLogin(page, FORMAT_SLUG, OWNER_EMAIL, "path", /\/r\/e2e-format\/(pos|manage)/);
    expect((await page.goto(USAGE))?.status()).toBe(403);
    await expect(page.getByText("Closed orders")).toHaveCount(0);
  });

  test("signed out, the Usage page goes to the login page", async ({ page }) => {
    await page.goto(USAGE);
    await expect(page).toHaveURL(/\/admin\/login/);
  });
});
