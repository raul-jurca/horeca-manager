import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { emailLogin, expectStatus, subdomain, unlockManage, MANAGE_LANDING } from "./helpers";

// Plan guards on the fixed-plan test tenants (spec 013 AC 11, 13, 19, 23): e2e-menu is on Menu and
// e2e-service on Service, so nothing here depends on the demo tenant's plan. Read-only: no test
// changes any data, so desktop and tablet can run them in parallel.

const MENU = "e2e-menu";
const SERVICE = "e2e-service";
const NOT_IN_PLAN = { heading: "Not in your plan", switchForm: "Switch the demo plan" };

/** Names of the links in the staff top bar. */
async function navLinks(page: Page): Promise<string[]> {
  return page.getByRole("navigation", { name: "Staff areas" }).getByRole("link").allInnerTexts();
}

test.describe("plan Menu (e2e-menu)", () => {
  test("a member on /pos gets 403 with the locked page naming the POS and the Service plan", async ({
    page,
  }) => {
    await emailLogin(page, MENU, `waiter@${MENU}.test`, "path", /\/pos$/);
    await expectStatus(page, `/r/${MENU}/pos`, 403);
    await expect(page).toHaveTitle("Not in your plan: The POS");
    await expect(page.getByRole("heading", { name: NOT_IN_PLAN.heading })).toBeVisible();
    await expect(page.getByText("The POS is included in the Service plan and above")).toBeVisible();
  });

  test("/pos/kitchen is 403 and names the kitchen and bar display", async ({ page }) => {
    await emailLogin(page, MENU, `waiter@${MENU}.test`, "path", /\/pos$/);
    await expectStatus(page, `/r/${MENU}/pos/kitchen`, 403);
    await expect(page).toHaveTitle("Not in your plan: The kitchen and bar display");
    await expect(page.getByText("The kitchen and bar display is included in the")).toBeVisible();
  });

  test("a real tenant's locked page has no demo plan switch form", async ({ page }) => {
    await emailLogin(page, MENU, `waiter@${MENU}.test`, "path", /\/pos$/);
    await expectStatus(page, `/r/${MENU}/pos`, 403);
    await expect(page.getByRole("heading", { name: NOT_IN_PLAN.heading })).toBeVisible();
    await expect(page.getByRole("heading", { name: NOT_IN_PLAN.switchForm })).toHaveCount(0);
    await expect(page.locator("form")).toHaveCount(0);
    // And the direct form of the page, signed in, shows none either.
    await expectStatus(page, `/r/${MENU}/not-in-plan?feature=pos`, 403);
    await expect(page.locator("form")).toHaveCount(0);
  });

  test("a manager opens /manage and /manage/qr (menu admin is on every plan); the nav has no POS links", async ({
    page,
  }) => {
    await emailLogin(page, MENU, `manager@${MENU}.test`, "path", MANAGE_LANDING);
    await unlockManage(page, /\/manage$/);
    await expectStatus(page, `/r/${MENU}/manage`, 200);
    expect(await navLinks(page)).toEqual(["Manage"]);
    // The Admin navigation follows the plan too: no reservation or queue settings on the Menu plan.
    await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link")).toHaveText([
      "Dashboard",
      "Menu",
      "Staff",
      "QR code",
      "Settings",
    ]);
    await expectStatus(page, `/r/${MENU}/manage/qr`, 200);
    await expect(
      page.getByRole("heading", { level: 1, name: "QR code for the menu" }),
    ).toBeVisible();
    // The same manager is locked out of the POS.
    await expectStatus(page, `/r/${MENU}/pos`, 403);
  });

  test("the subdomain form is locked too", async ({ page }) => {
    await emailLogin(page, MENU, `waiter@${MENU}.test`, "subdomain", /\/pos$/);
    await expectStatus(page, `${subdomain(MENU)}/pos`, 403);
    await expect(page).toHaveTitle("Not in your plan: The POS");
  });

  test("signed out, /pos and /pos/kitchen redirect to login (307), not to the locked page", async ({
    request,
  }) => {
    for (const path of ["/pos", "/pos/kitchen"]) {
      const res = await request.get(`/r/${MENU}${path}`, { maxRedirects: 0 });
      expect(res.status(), path).toBe(307);
      expect(res.headers().location, path).toContain(`/r/${MENU}/login`);
    }
  });
});

test.describe("plan Service (e2e-service)", () => {
  test("a member opens /pos (200) and the kitchen display", async ({ page }) => {
    await emailLogin(page, SERVICE, `waiter@${SERVICE}.test`, "path", /\/pos$/);
    await expectStatus(page, `/r/${SERVICE}/pos`, 200);
    await expect(page.getByRole("heading", { name: NOT_IN_PLAN.heading })).toHaveCount(0);
    await expectStatus(page, `/r/${SERVICE}/pos/kitchen`, 200);
  });

  test("the nav of a waiter shows the POS links and no manage links", async ({ page }) => {
    await emailLogin(page, SERVICE, `waiter@${SERVICE}.test`, "path", /\/pos$/);
    expect(await navLinks(page)).toEqual(["POS", "Orders", "Kitchen", "Bar"]);
  });

  test("the nav of a manager shows every staff link", async ({ page }) => {
    await emailLogin(page, SERVICE, `manager@${SERVICE}.test`, "path", MANAGE_LANDING);
    expect(await navLinks(page)).toEqual(["POS", "Orders", "Kitchen", "Bar", "Manage"]);
  });

  test("the subdomain form works", async ({ page }) => {
    await emailLogin(page, SERVICE, `waiter@${SERVICE}.test`, "subdomain", /\/pos$/);
    await expectStatus(page, `${subdomain(SERVICE)}/pos`, 200);
  });

  test("signed out, /pos redirects to login (307)", async ({ request }) => {
    const res = await request.get(`/r/${SERVICE}/pos`, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers().location).toContain(`/r/${SERVICE}/login`);
  });
});

test.describe("plans and tenant isolation", () => {
  test("a member of e2e-service has no access to e2e-menu", async ({ page }) => {
    await emailLogin(page, SERVICE, `waiter@${SERVICE}.test`, "path", /\/pos$/);
    // Same host, so the cookie is sent: signed in, but not a member of e2e-menu.
    await expectStatus(page, `/r/${MENU}/pos`, 403);
    await expect(
      page.getByRole("heading", { name: "You don't have access to this page" }),
    ).toBeVisible();
  });
});
