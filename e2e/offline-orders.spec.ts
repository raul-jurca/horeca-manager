import { expect, type Browser, type Page } from "@playwright/test";
import { test } from "./support/test";
import {
  ITEMS,
  OFFLINE_TABLES,
  cleanTables,
  ensureOfflineTables,
  linesOn,
  login,
  menuTile,
  openOrderAs,
  orderUrl,
  setItemAvailable,
} from "./pos-support";

// Spec 007 AC 30 to 36: the offline order queue. Runs in the serial `pos` project, on tables of its own (E2E-OF1..OF8)
// in the Bistro "E2E" area. "Offline" is the browser's network switch (`context.setOffline`), which fails every request
// and fires the `offline` and `online` events. A table is loaded online first (a cold offline start is out of scope).

const WAITER = "waiter@bistro.demo";
const food = ITEMS.bistro;
const SNITEL = "Șnițel de pui";

test.beforeAll(async () => {
  await ensureOfflineTables();
});

const banner = (page: Page) => page.getByTestId("offline-banner");
/** The banner's live region stays in the page (so a screen reader hears the changes) but says nothing. */
const expectNoBanner = (page: Page) => expect(banner(page)).toHaveText("");
const notSent = (page: Page) => page.getByText("Not sent", { exact: true });

/** The kitchen display of the tablet user, live. */
async function openKitchen(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const page = await (await browser.newContext({ baseURL })).newPage();
  await login(page, "bistro", "kitchen@bistro.demo");
  await page.goto("/r/bistro/pos/kitchen");
  await expect(page.getByRole("status").getByText("Live")).toBeVisible();
  return page;
}
const ticketOf = (page: Page, label: string) =>
  page.getByTestId("ticket").filter({ has: page.getByText(label, { exact: true }) });

test.describe("offline orders", () => {
  test("changes made offline show as Not sent, and reach the kitchen once when the connection is back", async ({
    page,
    context,
    browser,
    baseURL,
  }) => {
    const table = OFFLINE_TABLES[0]!;
    await cleanTables([table.id]);
    const kitchen = await openKitchen(browser, baseURL);
    try {
      await login(page, "bistro", WAITER);
      await page.goto(orderUrl("bistro", table.id));
      await page.getByRole("button", { name: "Open order" }).click();
      await menuTile(page, food.a.name).click();
      await expect(page.getByRole("group", { name: `Quantity of ${food.a.name}` })).toContainText(
        "1",
      );
      await expectNoBanner(page);

      await context.setOffline(true);
      // Four changes: two new items, a quantity, and the send.
      await menuTile(page, food.b.name).click();
      await menuTile(page, SNITEL).click();
      await page.getByRole("button", { name: `Increase quantity of ${food.a.name}` }).click();
      await page.getByRole("button", { name: "Send", exact: true }).click();

      await expect(banner(page)).toContainText("Offline: 4 changes not sent");
      await expect(notSent(page).first()).toBeVisible();
      await expect(
        page.getByRole("list", { name: "Order lines" }).getByText("Not sent", { exact: true }),
      ).toHaveCount(3);
      expect(await linesOn(table.id)).toHaveLength(1);
      await expect(ticketOf(kitchen, table.label)).toHaveCount(0);

      await context.setOffline(false);
      await expectNoBanner(page);
      await expect(ticketOf(kitchen, table.label)).toHaveCount(1);
      await expect(ticketOf(kitchen, table.label)).toContainText(food.b.name);
      await expect(ticketOf(kitchen, table.label)).toContainText(SNITEL);

      const lines = await linesOn(table.id);
      expect(lines).toHaveLength(3);
      expect(lines.every((l) => l.status !== "draft")).toBe(true);
      expect(lines.find((l) => l.menu_item_id === food.a.id)?.quantity).toBe(2);
      // one send, one ticket, even after a reload and a second look
      await page.reload();
      await expect(ticketOf(kitchen, table.label)).toHaveCount(1);
      await expect(notSent(page)).toHaveCount(0);
    } finally {
      await context.setOffline(false);
      await kitchen.context().close();
    }
  });

  test("an item a manager turned off meanwhile ends in Needs attention with the reason, and can be discarded", async ({
    page,
    context,
  }) => {
    const table = OFFLINE_TABLES[1]!;
    await cleanTables([table.id]);
    try {
      await login(page, "bistro", WAITER);
      await page.goto(orderUrl("bistro", table.id));
      await page.getByRole("button", { name: "Open order" }).click();
      await menuTile(page, food.a.name).click();
      await expect(page.getByRole("group", { name: `Quantity of ${food.a.name}` })).toBeVisible();

      await context.setOffline(true);
      await menuTile(page, food.b.name).click();
      await expect(banner(page)).toContainText("Offline: 1 change not sent");
      await setItemAvailable(food.b.id, false);

      await context.setOffline(false);
      await expect(banner(page)).toContainText("1 change needs attention");
      await banner(page).getByRole("button", { name: "Review" }).click();
      const dialog = page.getByRole("dialog", { name: "Needs attention" });
      await expect(dialog).toContainText("Add item");
      await expect(dialog).toContainText("This item is sold out.");
      await dialog.getByRole("button", { name: "Discard" }).click();
      await expectNoBanner(page);
      const lines = await linesOn(table.id);
      expect(lines.map((l) => l.menu_item_id)).toEqual([food.a.id]);
    } finally {
      await setItemAvailable(food.b.id, true);
    }
  });

  test("a table opened on another device meanwhile is a conflict, and 'Add to that order' puts the items on it", async ({
    page,
    context,
  }) => {
    const table = OFFLINE_TABLES[2]!;
    await cleanTables([table.id]);
    await login(page, "bistro", WAITER);
    await page.goto(orderUrl("bistro", table.id));
    await expect(
      page.getByRole("heading", { level: 1, name: `Table ${table.label}` }),
    ).toBeVisible();

    await context.setOffline(true);
    await page.getByRole("button", { name: "Open order" }).click();
    await menuTile(page, food.a.name).click();
    await expect(banner(page)).toContainText("Offline: 2 changes not sent");

    // the other device (a second login, as the host would do) opens the table first
    const otherOrder = await openOrderAs(WAITER, "bistro", table.id);

    await context.setOffline(false);
    await expect(banner(page)).toContainText(/needs? attention/);
    await banner(page).getByRole("button", { name: "Review" }).click();
    const dialog = page.getByRole("dialog", { name: "Needs attention" });
    await expect(dialog).toContainText(`Table ${table.label} was opened on another device`);
    await expect(dialog.getByRole("button", { name: "Discard" })).toBeVisible();
    await dialog.getByRole("button", { name: "Add to that order" }).click();

    await expectNoBanner(page);
    const lines = await linesOn(table.id);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ order_id: otherOrder, menu_item_id: food.a.id });
  });

  test("on a shared tablet another user never sends the first user's unsent changes", async ({
    page,
    context,
  }) => {
    const table = OFFLINE_TABLES[3]!;
    await cleanTables([table.id]);
    await login(page, "bistro", WAITER);
    await page.goto(orderUrl("bistro", table.id));
    await page.getByRole("button", { name: "Open order" }).click();
    await menuTile(page, food.a.name).click();
    await expect(page.getByRole("group", { name: `Quantity of ${food.a.name}` })).toBeVisible();

    await context.setOffline(true);
    await menuTile(page, food.b.name).click();
    await expect(banner(page)).toContainText("Offline: 1 change not sent");

    // the session ends without a sign-out (the battery dies, the cookie expires); the next person signs in
    await context.clearCookies();
    await context.setOffline(false);
    await login(page, "bistro", "manager@bistro.demo");
    await page.goto(orderUrl("bistro", table.id));
    await expect(notSent(page)).toHaveCount(0);
    await expectNoBanner(page);
    // give a wrongly shared queue time to replay
    await page.waitForTimeout(2000);
    expect((await linesOn(table.id)).map((l) => l.menu_item_id)).toEqual([food.a.id]);

    // the first user comes back: the items are still theirs, and go out now
    await context.clearCookies();
    await login(page, "bistro", WAITER);
    await page.goto(orderUrl("bistro", table.id));
    await expect
      .poll(async () => (await linesOn(table.id)).map((l) => l.menu_item_id).sort(), {
        timeout: 30_000,
      })
      .toEqual([food.a.id, food.b.id].sort());
    await expectNoBanner(page);
  });
});
