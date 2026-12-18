import { expect, test } from "@playwright/test";
import { demoLogin, emailLogin, expectStatus } from "./helpers";

// enable when #10 (/pos placeholder) is merged: /pos does not exist yet, so
// these cases are skipped to keep the suite green. Remove `.fixme` then.
test.describe("/pos placeholder", () => {
  test.fixme("waiter reaches /r/bistro/pos and sees the staff header", async ({ page }) => {
    await demoLogin(page, "bistro", "waiter");
    await expectStatus(page, "/r/bistro/pos", 200);
    await expect(page.getByText("Bistro Central").first()).toBeVisible();
    await expect(page.getByText("waiter", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  });

  test.fixme("barul-vechi staff gets 403 on bistro /pos", async ({ page }) => {
    // The email form refuses staff@barul-vechi on bistro, so sign in at their own
    // tenant first; the session is host-only per origin but shared across paths.
    await emailLogin(page, "barul-vechi", "staff@barul-vechi.demo");
    await page.waitForURL(/\/r\/barul-vechi\/(?!login)/);
    await expectStatus(page, "/r/bistro/pos", 403);
  });

  test.fixme("guests are redirected to login from /pos", async ({ page }) => {
    await page.goto("/r/bistro/pos");
    await expect(page).toHaveURL(/\/r\/bistro\/login\?next=%2Fpos$/);
  });
});
