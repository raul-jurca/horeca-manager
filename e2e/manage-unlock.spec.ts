import { expect } from "@playwright/test";
import { test } from "./support/test";
import { demoLogin, unlockManage } from "./helpers";
import { watchHydration } from "./support/hydration";

// Spec 006 AC 2, 3, 5: the password form, "Close now" and the demo note. The server-side rules (tenant binding,
// revocation on leaving, the lockout) are the qa task's (A4); this covers what the screens show.
test.describe("/manage password gate (UI)", () => {
  test("the form shows the email and the demo password, and a wrong password says so", async ({
    page,
  }) => {
    await demoLogin(page, "bistro", "manager");
    await expect(
      page.getByRole("heading", { level: 1, name: "To enter Admin, type your password" }),
    ).toBeVisible();
    await expect(page.getByLabel(/^Password for /)).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
    await expect(page.getByLabel(/^Password for /)).toBeFocused();
    await expect(page.getByText("Password for manager@bistro.demo")).toBeVisible();
    // Q-T: the demo restaurant shows the password.
    await expect(page.getByText("Demo: the password is")).toContainText("Password@123!");

    await page.getByLabel(/^Password for /).fill("not-the-password");
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Error:" })).toContainText(
      "Incorrect password",
    );
    await expect(page.getByLabel(/^Password for /)).toBeFocused();
  });

  test("unlocking opens the dashboard; Close now locks it again", async ({ page }) => {
    const expectNoHydrationWarnings = watchHydration(page);
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page, /\/r\/bistro\/manage$/);
    const nav = page.getByRole("navigation", { name: "Admin" });
    await expect(nav.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(nav.getByRole("link", { name: /Queue settings/ })).toBeVisible();
    await expect(nav.getByRole("link", { name: /Reservation settings/ })).toBeVisible();
    await expect(page.getByText(/Locked again after 10 minutes/)).toBeVisible();
    // The staff header is hydrated by now: nothing in the console may say the server HTML differed (#177).
    expectNoHydrationWarnings();

    await page.getByRole("button", { name: "Close now" }).click();
    await expect(page).toHaveURL(/\/r\/bistro\/manage\/unlock$/);
    await page.goto("/r/bistro/manage/qr");
    await expect(page).toHaveURL(/\/r\/bistro\/manage\/unlock\?next=%2Fmanage%2Fqr$/);
    // The next page asked for is where the password leads.
    await unlockManage(page, /\/r\/bistro\/manage\/qr$/);
  });

  test("the token survives the prefetch of the links out of Admin", async ({ page }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page, /\/r\/bistro\/manage$/);
    // Production build: the proxy cannot tell a prefetch from a real navigation, so links out of /manage
    // must not be prefetched at all (a prefetched /pos page would revoke the token).
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1_500);
    await expect(page.getByRole("button", { name: "Close now" })).toBeVisible();
    await page
      .getByRole("navigation", { name: "Admin" })
      .getByRole("link", { name: "QR code" })
      .click();
    await expect(page).toHaveURL(/\/r\/bistro\/manage\/qr$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "QR code for the menu" }),
    ).toBeVisible();
  });
});
