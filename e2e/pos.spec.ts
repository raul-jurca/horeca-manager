import { expect } from "@playwright/test";
import { test } from "./support/test";
import { demoLogin, emailLogin, expectStatus } from "./helpers";
import { watchHydration } from "./support/hydration";

const PAGE_TEXT = "arrive in phase 3";

test.describe("/pos access and table map", () => {
  test("waiter reaches /r/bistro/pos and sees the POS heading and staff header", async ({
    page,
  }) => {
    await demoLogin(page, "bistro", "waiter");
    await expectStatus(page, "/r/bistro/pos", 200);
    await expect(page.getByRole("heading", { level: 1, name: "POS" })).toBeVisible();
    await expect(page.getByText("Bistro Central").first()).toBeVisible();
    await expect(page.getByText("waiter", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  });

  test("manager reaches /r/bistro/pos and sees the POS heading", async ({ page }) => {
    const expectNoHydrationWarnings = watchHydration(page);
    await demoLogin(page, "bistro", "manager");
    await expectStatus(page, "/r/bistro/pos", 200);
    await expect(page.getByRole("heading", { level: 1, name: "POS" })).toBeVisible();
    await expect(page.getByText("manager", { exact: true })).toBeVisible();
    // The staff header is hydrated by now: nothing in the console may say the server HTML differed (#177).
    await page.waitForLoadState("networkidle");
    expectNoHydrationWarnings();
  });

  test("barul-vechi staff gets 403 on bistro /pos with no page content", async ({ page }) => {
    // The email form refuses staff@barul-vechi on bistro, so sign in at their own
    // tenant first; the session is host-only per origin but shared across paths.
    await emailLogin(page, "barul-vechi", "staff@barul-vechi.demo");
    await page.waitForURL(/\/r\/barul-vechi\/(?!login)/);
    const res = await page.request.get("/r/bistro/pos");
    expect(res.status()).toBe(403);
    expect(await res.text()).not.toContain(PAGE_TEXT);
    await expectStatus(page, "/r/bistro/pos", 403);
  });

  test("signed out: 307 to login with next=/pos and no page content", async ({ request }) => {
    const res = await request.get("/r/bistro/pos", { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()["location"]).toMatch(/\/r\/bistro\/login\?next=%2Fpos$/);
    expect(await res.text()).not.toContain(PAGE_TEXT);
  });

  test("guests are redirected to login from /pos", async ({ page }) => {
    await page.goto("/r/bistro/pos");
    await expect(page).toHaveURL(/\/r\/bistro\/login\?next=%2Fpos$/);
  });
});
