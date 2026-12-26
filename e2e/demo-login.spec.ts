import { expect } from "@playwright/test";
import { test } from "./support/test";

// One-click logins exist only on the demo tenant (spec 013 AC 3). Read-only, parallel-safe.

test.describe("demo login visibility", () => {
  test("the demo tenant's login page has one-click buttons for manager, waiter, kitchen and host", async ({
    page,
  }) => {
    await page.goto("/r/bistro/login");
    await expect(page.getByRole("heading", { name: "Demo accounts" })).toBeVisible();
    for (const role of ["manager", "waiter", "kitchen", "host"]) {
      await expect(page.getByRole("button", { name: `Log in as ${role}` })).toBeVisible();
    }
    await expect(page.getByRole("button", { name: /^Log in as/ })).toHaveCount(4);
  });

  for (const slug of ["barul-vechi", "e2e-menu", "e2e-service"]) {
    test(`${slug} has the email form and no one-click buttons`, async ({ page }) => {
      await page.goto(`/r/${slug}/login`);
      await expect(page.getByRole("heading", { name: "Staff login" })).toBeVisible();
      await expect(page.getByLabel("Email")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Demo accounts" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^Log in as/ })).toHaveCount(0);
    });
  }

  test("the demo login action refuses a non-demo tenant, on the server", async ({ page }) => {
    await page.goto("/r/bistro/login");
    // Point the one-click form at a real tenant, as a hostile client could.
    await page.locator('input[name="tenant"]').evaluateAll((els) => {
      for (const el of els) (el as unknown as { value: string }).value = "barul-vechi";
    });
    await page.getByRole("button", { name: "Log in as manager" }).click();
    await expect(
      page.getByText("One-click demo logins are only available on the demo restaurant."),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/r\/bistro\/login/);
    // Nothing was signed in, on the page's own tenant or on the target.
    await page.goto("/r/bistro/manage");
    await expect(page).toHaveURL(/\/r\/bistro\/login\?next=%2Fmanage$/);
    await page.goto("/r/barul-vechi/manage");
    await expect(page).toHaveURL(/\/r\/barul-vechi\/login\?next=%2Fmanage$/);
  });
});
