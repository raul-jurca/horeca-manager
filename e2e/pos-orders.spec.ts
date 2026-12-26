import { expect, type Browser, type Page } from "@playwright/test";
import { test } from "./support/test";
import { demoLogin, emailLogin, subdomain } from "./helpers";
import {
  ITEMS,
  TENANT_ID,
  barulTable,
  bistroTable,
  cleanTables,
  kitchenSetLine,
  lineRow,
  login,
  menuTile,
  openE2eMap,
  ordersOn,
  orderUrl,
  seedOrder,
  signedIn,
  tile,
} from "./pos-support";

// Spec 003, AC 34 and 35 (the 003a part). Runs in the serial `pos` project. Each test owns one
// "E2E" area table and clears it first, so a retry starts clean. Rows are written through the UI
// or through the real roles (waiter, kitchen) with supabase-js; the service role only cleans.

async function newPage(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext({ baseURL });
  return context.newPage();
}

test.describe("orders: waiter", () => {
  test("opens a table, adds items, edits and removes a draft, then sends", async ({ page }) => {
    const table = bistroTable(1);
    await cleanTables([table]);
    const { a, b } = ITEMS.bistro;
    await demoLogin(page, "bistro", "waiter");
    await page.goto(orderUrl("bistro", table));
    await expect(page.getByRole("heading", { level: 1, name: "Table E2E-1" })).toBeVisible();

    await page.getByRole("button", { name: "Open order" }).click();
    await expect(page.getByText("No items yet")).toBeVisible();

    // A second tap on the same plain draft raises its quantity.
    await menuTile(page, a.name).click();
    const qty = page.getByRole("group", { name: `Quantity of ${a.name}` });
    await expect(qty).toContainText("1");
    await menuTile(page, a.name).click();
    await expect(qty).toContainText("2");
    await page.getByRole("button", { name: `Increase quantity of ${a.name}` }).click();
    await expect(qty).toContainText("3");
    await page.getByRole("button", { name: `Decrease quantity of ${a.name}` }).click();
    await expect(qty).toContainText("2");

    // A note survives the reload that follows the save.
    const note = page.getByLabel(`Note for ${a.name}`);
    await note.fill("fără usturoi");
    await note.press("Enter");
    // A reload proves the note was saved, not just typed.
    await expect(async () => {
      await page.reload();
      await expect(page.getByLabel(`Note for ${a.name}`)).toHaveValue("fără usturoi", {
        timeout: 1000,
      });
    }).toPass();

    // Add a second item, then remove it.
    await menuTile(page, b.name).click();
    await expect(lineRow(page, b.name)).toBeVisible();
    await lineRow(page, b.name).getByRole("button", { name: "Remove" }).click();
    await expect(lineRow(page, b.name)).toHaveCount(0);

    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(lineRow(page, a.name).getByText("Sent", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
    // Sent lines are no longer editable.
    await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);

    const orders = await ordersOn(table);
    expect(orders).toHaveLength(1);
    expect(orders[0]?.status).toBe("open");
  });

  test("cancels an order that has only draft lines", async ({ page }) => {
    const table = bistroTable(2);
    await cleanTables([table]);
    await demoLogin(page, "bistro", "waiter");
    await page.goto(orderUrl("bistro", table));
    await page.getByRole("button", { name: "Open order" }).click();
    await menuTile(page, ITEMS.bistro.a.name).click();
    await expect(lineRow(page, ITEMS.bistro.a.name)).toBeVisible();

    await page.getByRole("button", { name: "Cancel order" }).click();
    const dialog = page.getByRole("dialog", { name: "Cancel order" });
    await dialog.getByRole("button", { name: "Cancel order" }).click();

    await page.waitForURL(/\/r\/bistro\/pos$/);
    await page.getByRole("group", { name: "Areas" }).getByRole("button", { name: "E2E" }).click();
    await expect(tile(page, "E2E-2")).toContainText("Free");
    const orders = await ordersOn(table);
    expect(orders.map((o) => o.status)).toEqual(["cancelled"]);
  });

  test("marks a ready line served", async ({ page }) => {
    const table = bistroTable(4);
    await cleanTables([table]);
    const { a } = ITEMS.bistro;
    // Setup through the database functions and the real roles: the waiter sends, the kitchen
    // marks the line ready (the kitchen display arrives in 003b).
    const { lineIds } = await seedOrder("bistro", table, [{ id: a.id }], { send: true });
    await kitchenSetLine("bistro", lineIds[0]!, "ready");

    await demoLogin(page, "bistro", "waiter");
    await openE2eMap(page, "bistro");
    await expect(tile(page, "E2E-4")).toContainText("Attention");

    await page.goto(orderUrl("bistro", table));
    const row = lineRow(page, a.name);
    await expect(row.getByText("Ready", { exact: true })).toBeVisible();
    await row.getByRole("button", { name: "Served" }).click();
    await expect(row.getByText("Served", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Served" })).toHaveCount(0);
  });

  test("bill requested shows Bill on the map tile", async ({ page }) => {
    const table = barulTable(1);
    await cleanTables([table]);
    await seedOrder("barul-vechi", table, [{ id: ITEMS["barul-vechi"].a.id }], { send: true });
    await emailLogin(page, "barul-vechi", "waiter@barul-vechi.demo", "path", /\/pos$/);

    await page.goto(orderUrl("barul-vechi", table));
    await page.getByRole("button", { name: "Bill requested" }).click();
    await expect(page.getByText("Bill requested", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Undo bill request" })).toBeVisible();

    await openE2eMap(page, "barul-vechi");
    await expect(tile(page, "E2E-1")).toContainText("Bill");
  });
});

test.describe("orders: void", () => {
  test("a manager voids a sent line with a reason; a waiter has no void action", async ({
    page,
    browser,
    baseURL,
  }) => {
    const table = bistroTable(3);
    await cleanTables([table]);
    const { a } = ITEMS.bistro;
    await seedOrder("bistro", table, [{ id: a.id }], { send: true });

    // The waiter can mark it served but cannot void.
    const waiter = await newPage(browser, baseURL);
    await demoLogin(waiter, "bistro", "waiter");
    await waiter.goto(orderUrl("bistro", table));
    await expect(lineRow(waiter, a.name).getByRole("button", { name: "Served" })).toBeVisible();
    await expect(waiter.getByRole("button", { name: "Void", exact: true })).toHaveCount(0);
    await waiter.context().close();

    await demoLogin(page, "bistro", "manager");
    await page.goto(orderUrl("bistro", table));
    const row = lineRow(page, a.name);
    await row.getByRole("button", { name: "Void", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Void item" });
    // The reason is required.
    await dialog.getByRole("button", { name: "Void item" }).click();
    await expect(dialog.getByLabel("Reason (required)")).toBeVisible();
    await dialog.getByLabel("Reason (required)").fill("guest changed mind");
    await dialog.getByRole("button", { name: "Void item" }).click();

    await expect(dialog).toBeHidden();
    await expect(row.getByText("Voided", { exact: true })).toBeVisible();
    await expect(row.getByText("Reason: guest changed mind")).toBeVisible();
    await expect(row.getByText(a.name)).toHaveCSS("text-decoration-line", "line-through");
    // The line stays on the order, struck through, with no actions left.
    await expect(row.getByRole("button")).toHaveCount(0);
  });
});

test.describe("orders: realtime", () => {
  test("the map in a second context updates without a reload", async ({
    page,
    browser,
    baseURL,
  }) => {
    const table = barulTable(2);
    await cleanTables([table]);
    const slug = "barul-vechi";

    // Context B watches the map.
    await emailLogin(page, slug, "waiter@barul-vechi.demo", "path", /\/pos$/);
    await openE2eMap(page, slug);
    await page.evaluate(() => {
      (globalThis as Record<string, unknown>).__noReload = true;
    });
    await expect(tile(page, "E2E-2")).toContainText("Free");

    // Context A opens and sends.
    const a = await newPage(browser, baseURL);
    await emailLogin(a, slug, "waiter@barul-vechi.demo", "path", /\/pos$/);
    await a.goto(orderUrl(slug, table));
    await a.getByRole("button", { name: "Open order" }).click();
    await expect(tile(page, "E2E-2")).toContainText("Seated");
    await menuTile(a, ITEMS[slug].a.name).click();
    await expect(lineRow(a, ITEMS[slug].a.name)).toBeVisible();
    await a.getByRole("button", { name: "Send", exact: true }).click();
    await expect(lineRow(a, ITEMS[slug].a.name).getByText("Sent", { exact: true })).toBeVisible();

    await a.getByRole("button", { name: "Bill requested" }).click();
    await expect(tile(page, "E2E-2")).toContainText("Bill");

    // B never navigated: the marker set before the changes is still there.
    expect(await page.evaluate(() => (globalThis as Record<string, unknown>).__noReload)).toBe(
      true,
    );
    await a.context().close();
  });
});

test.describe("orders: host is read-only", () => {
  test("a host can view the map and an order, has no write controls, and a direct call fails", async ({
    page,
  }) => {
    const table = barulTable(3);
    await cleanTables([table]);
    const slug = "barul-vechi";
    const { a } = ITEMS[slug];
    const { orderId, lineIds } = await seedOrder(slug, table, [{ id: a.id }], { send: true });

    await login(page, slug, "host@barul-vechi.demo");
    await openE2eMap(page, slug);
    await tile(page, "E2E-3").click();
    await page.getByRole("link", { name: "View table" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Table E2E-3" })).toBeVisible();
    await expect(lineRow(page, a.name)).toBeVisible();
    await expect(page.getByText("View only")).toBeVisible();
    for (const name of ["Send", "Bill requested", "Cancel order", "Open order"]) {
      await expect(page.getByRole("button", { name })).toHaveCount(0);
    }
    await expect(lineRow(page, a.name).getByRole("button")).toHaveCount(0);
    await expect(menuTile(page, ITEMS[slug].b.name)).toBeDisabled();

    // A direct attempt with the host's own session is refused by the database function.
    const host = await signedIn("host@barul-vechi.demo");
    const p_tenant_id = TENANT_ID[slug];
    const attempts = await Promise.all([
      host.rpc("pos_add_line", {
        p_tenant_id,
        p_order_id: orderId,
        p_menu_item_id: ITEMS[slug].b.id,
        p_quantity: 1,
        p_note: "",
        p_client_key: crypto.randomUUID(),
      }),
      host.rpc("pos_set_line_status", { p_tenant_id, p_line_id: lineIds[0], p_status: "served" }),
      host.rpc("pos_set_bill_requested", {
        p_tenant_id,
        p_order_id: orderId,
        p_requested: true,
        p_expected_version: 2,
      }),
      host.rpc("pos_cancel_order", { p_tenant_id, p_order_id: orderId, p_expected_version: 2 }),
    ]);
    for (const res of attempts) {
      expect(res.error?.message).toBe("forbidden");
      expect(res.error?.code).toBe("42501");
    }
    const orders = await ordersOn(table);
    expect(orders.map((o) => o.status)).toEqual(["open"]);
    await page.reload();
    await expect(lineRow(page, a.name).getByText("Sent", { exact: true })).toBeVisible();
  });
});

test.describe("orders: tenant isolation", () => {
  test("another tenant's tableId shows not found, by path and by subdomain", async ({ page }) => {
    await demoLogin(page, "bistro", "waiter");
    await page.goto(orderUrl("bistro", barulTable(1)));
    await expect(page.getByRole("heading", { name: "Table not found" })).toBeVisible();
    await expect(page.getByText("Table E2E-1")).toHaveCount(0);

    await page.goto(orderUrl("bistro", "not-a-uuid"));
    await expect(page.getByRole("heading", { name: "Table not found" })).toBeVisible();

    await demoLogin(page, "bistro", "waiter", "subdomain");
    await page.goto(`${subdomain("bistro")}/pos/tables/${barulTable(1)}`);
    await expect(page.getByRole("heading", { name: "Table not found" })).toBeVisible();
  });

  test("a member of the other tenant gets 403 on /pos and on an order screen", async ({ page }) => {
    await login(page, "barul-vechi", "staff@barul-vechi.demo");
    for (const url of ["/r/bistro/pos", orderUrl("bistro", bistroTable(1))]) {
      const res = await page.request.get(url);
      expect(res.status()).toBe(403);
      expect(await res.text()).not.toContain("E2E-1");
    }
    const sub = await page.request.get(`${subdomain("bistro")}/pos`);
    // No session on the other origin: it ends on the login page, never on the map.
    expect(sub.url()).toContain("/login");
    expect(await sub.text()).not.toContain("E2E-1");
  });
});

test.describe("orders: tablet, 1280x800 with touch", () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true });

  test("the order screen can add and send with taps", async ({ page }) => {
    const table = barulTable(4);
    await cleanTables([table]);
    const slug = "barul-vechi";
    const { a } = ITEMS[slug];
    await emailLogin(page, slug, "waiter@barul-vechi.demo", "path", /\/pos$/);
    await page.goto(orderUrl(slug, table));

    await page.getByRole("button", { name: "Open order" }).tap();
    const tileBox = await menuTile(page, a.name).boundingBox();
    expect(tileBox?.height).toBeGreaterThanOrEqual(44);
    await menuTile(page, a.name).tap();
    await expect(lineRow(page, a.name)).toBeVisible();

    const send = page.getByRole("button", { name: "Send", exact: true });
    expect((await send.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await send.tap();
    await expect(lineRow(page, a.name).getByText("Sent", { exact: true })).toBeVisible();
    // Menu and order sit side by side at this width: no tab switch is needed.
    await expect(page.getByRole("group", { name: "Show" })).toBeHidden();
  });
});

// #239: the order screen on a phone. Its one-column grid sized itself to the menu's category chips
// (541 px at 390 px) until the column became `minmax(0, 1fr)`.
test.describe("orders: phone (390 px)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("an open order is not wider than the screen", async ({ page }) => {
    const table = bistroTable(2);
    await cleanTables([table]);
    await demoLogin(page, "bistro", "waiter");
    await page.goto(orderUrl("bistro", table));
    await page.getByRole("button", { name: "Open order" }).click();
    const toggle = page.getByRole("group", { name: "Show" });
    await expect(toggle.getByRole("button", { name: "Menu" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await menuTile(page, ITEMS.bistro.a.name).click();
    for (const view of [/^Menu/, /^Order/]) {
      const button = toggle.getByRole("button", { name: view });
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      const widths = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        screen: document.documentElement.clientWidth,
      }));
      expect(widths.page, `${view} view scrollWidth`).toBeLessThanOrEqual(widths.screen);
    }
    await expect(lineRow(page, ITEMS.bistro.a.name)).toBeVisible();
  });
});
