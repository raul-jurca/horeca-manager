import { expect, test, type Browser, type Page } from "@playwright/test";
import { demoLogin, root } from "./helpers";
import {
  bistroPlan,
  bistroTable,
  cleanTables,
  ITEMS,
  lineRow,
  menuTile,
  orderUrl,
  orderLines,
  ordersOn,
  seedOrder,
  setBistroPlan,
} from "./pos-support";

// The demo plan switch (spec 013 AC 15-18), against the demo tenant. It changes bistro's plan for a
// moment, so it runs alone, after every other project (project `demo-switch`), and always puts the
// plan back to Full. Bistro's E2E-1 table is free here: the `pos` project has finished. `set_demo_plan` allows one change per 5 seconds: helpers retry the switch until
// that window has passed instead of sleeping.

test.describe.configure({ mode: "serial" });

const STATUS_RATE_LIMITED = "Wait a moment before switching again";

test.beforeEach(async () => {
  await setBistroPlan("full");
});
test.afterAll(async () => {
  await setBistroPlan("full");
});

async function newPage(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext({ baseURL });
  return context.newPage();
}

const navLinks = (page: Page) =>
  page.getByRole("navigation", { name: "Staff areas" }).getByRole("link").allInnerTexts();

/** Pick a plan in the banner dropdown; when the 5 s window is still open, try again until it is not. */
async function pickPlan(page: Page, plan: "Menu" | "Service" | "Full") {
  const select = page.getByLabel("Demo plan");
  await expect(async () => {
    await select.selectOption({ label: plan });
    await expect(page.getByText(`Plan switched to ${plan}`)).toBeVisible({ timeout: 2_000 });
  }).toPass({ intervals: [1_000], timeout: 20_000 });
}

test("the dropdown locks the POS on a second page within seconds and the nav drops its links", async ({
  browser,
  baseURL,
}) => {
  const manager = await newPage(browser, baseURL);
  await demoLogin(manager, "bistro", "manager");
  const waiter = await newPage(browser, baseURL);
  await demoLogin(waiter, "bistro", "waiter");
  await waiter.goto("/r/bistro/pos");
  await expect(waiter.getByRole("status").getByText("Live")).toBeVisible();
  await manager.evaluate(() => {
    (globalThis as Record<string, unknown>).__noReload = true;
  });
  expect(await navLinks(manager)).toContain("POS");

  await pickPlan(manager, "Menu");

  // The waiter's open page is refreshed (no reload) into the locked state.
  await expect(waiter.getByRole("heading", { name: "Not in your plan" })).toBeVisible({
    timeout: 10_000,
  });
  // The manager's own page lost the POS links.
  await expect.poll(() => navLinks(manager), { timeout: 10_000 }).toEqual(["Manage", "QR code"]);
  // The manager's page followed by router.refresh, not a reload: the marker set before the switch is still there.
  // (The waiter's /pos is answered by the proxy's 403 document, which the client loads as a full page, so no
  // marker check there.)
  expect(await manager.evaluate(() => (globalThis as Record<string, unknown>).__noReload)).toBe(
    true,
  );
  expect(await bistroPlan()).toBe("menu");
});

/**
 * A waiter's page that was rendered on Full while the plan drops to Menu behind its back (set in the
 * database, so no refresh message is sent), then adds a line. Returns the page and the order id.
 */
async function addLineAfterDowngrade(browser: Browser, baseURL: string | undefined, table: string) {
  const { orderId } = await seedOrder("bistro", table, [{ id: ITEMS.bistro.a.id }]);
  const waiter = await newPage(browser, baseURL);
  await demoLogin(waiter, "bistro", "waiter");
  await waiter.goto(orderUrl("bistro", table));
  await expect(lineRow(waiter, ITEMS.bistro.a.name)).toBeVisible();
  await setBistroPlan("menu");
  await menuTile(waiter, ITEMS.bistro.b.name).click();
  return { waiter, orderId };
}

test("an action started before the refresh is refused (not just hidden), and Full brings the order back", async ({
  browser,
  baseURL,
}) => {
  const table = bistroTable(1);
  await cleanTables([table]);
  try {
    const { waiter, orderId } = await addLineAfterDowngrade(browser, baseURL, table);
    // Refused: an error shows, no line was added.
    await expect(waiter.getByRole("alert")).toBeVisible();
    await expect(lineRow(waiter, ITEMS.bistro.b.name)).toHaveCount(0);
    expect(await orderLines(orderId)).toEqual([ITEMS.bistro.a.name]);
    // Downgrades never delete data: the order is still open, and Full brings it back as it was.
    await setBistroPlan("full");
    expect((await ordersOn(table)).map((o) => o.status)).toEqual(["open"]);
    await waiter.goto(orderUrl("bistro", table));
    await expect(lineRow(waiter, ITEMS.bistro.a.name)).toBeVisible();
    await expect(lineRow(waiter, ITEMS.bistro.b.name)).toHaveCount(0);
  } finally {
    await setBistroPlan("full");
    await cleanTables([table]);
  }
});

// DEFECT (reported to the tech lead): spec 013 AC 11 says an action in flight shows "Not in your plan
// (Service)". The proxy answers the Server Action POST with the locked page's 403 HTML first, so the client
// shows "Something went wrong. Try again." `test.fail` keeps this green while the defect exists and turns
// red when it is fixed: then drop the `test.fail` line.
test("the refused action says 'Not in your plan (Service)'", async ({ browser, baseURL }) => {
  test.fail();
  const table = bistroTable(2);
  await cleanTables([table]);
  try {
    const { waiter } = await addLineAfterDowngrade(browser, baseURL, table);
    await expect(waiter.getByRole("alert")).toContainText("Not in your plan (Service)", {
      timeout: 5_000,
    });
  } finally {
    await setBistroPlan("full");
    await cleanTables([table]);
  }
});

test("a second switch inside 5 seconds shows the rate-limit error", async ({ page }) => {
  await demoLogin(page, "bistro", "manager");
  await pickPlan(page, "Menu");
  // Right after a success: refused.
  await page.getByLabel("Demo plan").selectOption({ label: "Service" });
  await expect(page.getByRole("status")).toContainText(`Error: ${STATUS_RATE_LIMITED}`);
  expect(await bistroPlan()).toBe("menu");
  // The select goes back to the real plan.
  await expect(page.getByLabel("Demo plan")).toHaveValue("menu");
});

test("the locked page's switch form brings the plan back and returns to /pos", async ({
  browser,
  baseURL,
}) => {
  await setBistroPlan("menu");
  const waiter = await newPage(browser, baseURL);
  await demoLogin(waiter, "bistro", "waiter");
  await waiter.goto("/r/bistro/pos");
  await expect(waiter.getByRole("heading", { name: "Switch the demo plan" })).toBeVisible();
  const full = waiter.getByRole("button", { name: "Switch to Full" });
  // The form posts (303 back to /pos). If an earlier test's 5 s window is open the page re-renders
  // with the error; click again until it is not.
  await expect(async () => {
    await full.click();
    await expect(waiter).toHaveURL(/\/r\/bistro\/pos$/, { timeout: 3_000 });
    await expect(waiter.getByRole("heading", { name: "Not in your plan" })).toHaveCount(0, {
      timeout: 3_000,
    });
  }).toPass({ intervals: [1_000], timeout: 20_000 });
  expect(await bistroPlan()).toBe("full");
  await expect(waiter.getByRole("status").getByText("Live")).toBeVisible();
});

test.describe("the locked page's POST route", () => {
  test("a POST with a foreign Origin is 403 and changes nothing", async ({ page }) => {
    await setBistroPlan("menu");
    await demoLogin(page, "bistro", "waiter");
    const res = await page.request.post("/r/bistro/not-in-plan", {
      headers: { origin: "http://evil.test" },
      form: { plan_code: "full", feature: "pos" },
      maxRedirects: 0,
    });
    expect(res.status()).toBe(403);
    expect(await bistroPlan()).toBe("menu");
  });

  test("return_to=//evil.test is not followed: 303 to the restaurant page", async ({ page }) => {
    await setBistroPlan("menu");
    await demoLogin(page, "bistro", "waiter");
    await expect(async () => {
      const res = await page.request.post("/r/bistro/not-in-plan", {
        headers: { origin: root },
        form: { plan_code: "full", feature: "pos", return_to: "//evil.test" },
        maxRedirects: 0,
      });
      expect(res.status()).toBe(303); // 429 while the 5 s window of an earlier switch is open
      expect(res.headers().location).toBe("/r/bistro");
    }).toPass({ intervals: [1_000], timeout: 20_000 });
    expect(await bistroPlan()).toBe("full");
  });

  test("signed out, the POST is refused and the plan is unchanged", async ({ request }) => {
    await setBistroPlan("menu");
    const res = await request.post("/r/bistro/not-in-plan", {
      headers: { origin: root },
      form: { plan_code: "full", feature: "pos" },
      maxRedirects: 0,
    });
    expect(res.status()).toBe(403);
    expect(await bistroPlan()).toBe("menu");
  });
});
