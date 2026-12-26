import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { Cleanup } from "./support/invites";
import { clientFor, loginPos } from "./support/staff";
import {
  addCategory,
  addItem,
  dialog,
  itemNames,
  itemRow,
  menuAdminUrl,
  openManagePage,
  openOrderWith,
  publicMenuUrl,
  resultLine,
  tab,
  tenantWith,
} from "./support/manage-menu";
import { serviceDb } from "./support/invites";

// Spec 006 AC 10-12: items (create with a price typed in the tenant's format, edit, availability, the Recommended
// star, reorder, delete vs archive) and what the public menu and the POS show. Every test has its own restaurant.
test.describe.configure({ timeout: 90_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const posOrderUrl = (t: { slug: string; tableId: string }) =>
  `/r/${t.slug}/pos/tables/${t.tableId}`;
const publicRow = (page: Page, name: string) => page.getByRole("link", { name: new RegExp(name) });
/** The POS item tile (its name starts with the item name). */
const posTile = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}(\\s|$)`) });

test.describe("items", () => {
  test("create an item with a price typed in the tenant's format, then edit it; the public menu follows", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    await addItem(owner, t, cat, "Existing dish", 1000);
    await page.goto(publicMenuUrl(t)); // prime the cache
    await expect(publicRow(page, "Existing dish")).toBeVisible();

    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    await page.getByRole("button", { name: "New item" }).click();
    const d = dialog(page);
    await d.getByRole("textbox", { name: "Name", exact: true }).fill("Gnocchi");
    await d.getByLabel("Description").fill("Potato dumplings, sage butter");
    await d.getByLabel("Price (lei)").fill("1.234,50");
    await d.getByLabel("Milk", { exact: true }).check();
    await d.getByRole("button", { name: "Save item" }).click();
    await expect(resultLine(page, "Gnocchi added.")).toBeVisible();
    await expect(itemRow(page, "Gnocchi")).toContainText(/1\.234,50\slei/);
    await expect(itemRow(page, "Gnocchi")).toContainText("Available");

    await page.goto(publicMenuUrl(t));
    await expect(publicRow(page, "Gnocchi")).toContainText(/1\.234,50\slei/);
    await expect(publicRow(page, "Gnocchi")).toContainText("Potato dumplings, sage butter");

    // Edit: the price field shows the stored value in the same format.
    await page.goto(menuAdminUrl(t));
    await page.getByRole("button", { name: "Edit Gnocchi" }).click();
    await expect(dialog(page).getByLabel("Price (lei)")).toHaveValue("1234,50");
    await dialog(page).getByLabel("Price (lei)").fill("48");
    await dialog(page).getByRole("textbox", { name: "Name", exact: true }).fill("Gnocchi al forno");
    await dialog(page).getByRole("button", { name: "Save item" }).click();
    await expect(resultLine(page, "Gnocchi al forno saved.")).toBeVisible();
    await expect(itemRow(page, "Gnocchi al forno")).toContainText(/48,00\slei/);

    await page.goto(publicMenuUrl(t));
    await expect(publicRow(page, "Gnocchi al forno")).toContainText(/48,00\slei/);
  });

  test("a price that is not a price, a blank name and too high a price are refused in the form", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    await addCategory(owner, t, "Mains");
    await openManagePage(page, t, "manager", menuAdminUrl(t), "Menu");
    await page.getByRole("button", { name: "New item" }).click();
    const d = dialog(page);
    await d.getByRole("button", { name: "Save item" }).click();
    await expect(d.getByText("Type a name.")).toBeVisible();
    await expect(d.getByText("Type a price like 14,00.")).toBeVisible();
    await d.getByRole("textbox", { name: "Name", exact: true }).fill("Soup");
    await d.getByLabel("Price (lei)").fill("12.5.5");
    await d.getByRole("button", { name: "Save item" }).click();
    await expect(d.getByText("Type a price like 14,00.")).toBeVisible();
    await d.getByLabel("Price (lei)").fill("1.000.000,01");
    await d.getByRole("button", { name: "Save item" }).click();
    await expect(d.getByText("The highest price is 1.000.000,00.")).toBeVisible();
    await d.getByLabel("Price (lei)").fill("0");
    await d.getByRole("button", { name: "Save item" }).click();
    await expect(resultLine(page, "Soup added.")).toBeVisible();
    await expect(itemRow(page, "Soup")).toContainText(/0,00\slei/);
  });

  test("'Unavailable today' on the admin list, 'Sold out' on the public menu and the POS, and back", async ({
    page,
    browser,
    baseURL,
  }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    await addItem(owner, t, cat, "Pikefish", 3100);
    await addItem(owner, t, cat, "Troutfish", 2900);
    await openOrderWith(t, []);
    await page.goto(publicMenuUrl(t));
    await expect(publicRow(page, "Pikefish")).not.toContainText("Sold out");

    const waiterCtx = await browser.newContext({ baseURL });
    const waiter = await waiterCtx.newPage();
    await loginPos(waiter, t, "waiter");
    await waiter.goto(posOrderUrl(t));
    await expect(posTile(waiter, "Pikefish")).toBeEnabled();

    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    await expect(itemRow(page, "Pikefish")).toContainText("Available");
    await page.getByRole("button", { name: "Edit Pikefish" }).click();
    await dialog(page).getByLabel("Available").uncheck();
    await dialog(page).getByRole("button", { name: "Save item" }).click();
    await expect(resultLine(page, "Pikefish saved.")).toBeVisible();
    await expect(itemRow(page, "Pikefish")).toContainText("Unavailable today");
    await expect(itemRow(page, "Troutfish")).not.toContainText("Unavailable today");

    await page.goto(publicMenuUrl(t));
    await expect(publicRow(page, "Pikefish")).toContainText("Sold out");
    await expect(publicRow(page, "Troutfish")).not.toContainText("Sold out");
    await waiter.reload();
    await expect(posTile(waiter, "Pikefish")).toBeDisabled();
    await expect(posTile(waiter, "Pikefish")).toContainText("Sold out");
    await expect(posTile(waiter, "Troutfish")).toBeEnabled();

    // And back.
    await page.goto(menuAdminUrl(t));
    await page.getByRole("button", { name: "Edit Pikefish" }).click();
    await dialog(page).getByLabel("Available").check();
    await dialog(page).getByRole("button", { name: "Save item" }).click();
    await expect(itemRow(page, "Pikefish")).toContainText("Available");
    await page.goto(publicMenuUrl(t));
    await expect(publicRow(page, "Pikefish")).not.toContainText("Sold out");
    await waiter.reload();
    await expect(posTile(waiter, "Pikefish")).toBeEnabled();
    await waiterCtx.close();
  });

  test("the Recommended star puts a 'House recommendation' badge on the public menu", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    await addItem(owner, t, cat, "Starfish", 3100);
    await addItem(owner, t, cat, "Plainfish", 2900);
    await page.goto(publicMenuUrl(t));
    await expect(page.getByText("House recommendation")).toHaveCount(0);

    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    const star = page.getByRole("button", { name: "Recommended: Starfish" });
    await expect(star).toHaveAttribute("aria-pressed", "false");
    await star.click();
    await expect(star).toHaveAttribute("aria-pressed", "true");
    await expect(star).toContainText("Recommended"); // text, not only an icon

    await page.goto(publicMenuUrl(t));
    await expect(publicRow(page, "Starfish")).toContainText("House recommendation");
    await expect(publicRow(page, "Plainfish")).not.toContainText("House recommendation");
    await expect(page.getByText("House recommendation")).toHaveCount(1);

    await page.goto(menuAdminUrl(t));
    await page.getByRole("button", { name: "Recommended: Starfish" }).click();
    await expect(page.getByRole("button", { name: "Recommended: Starfish" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await page.goto(publicMenuUrl(t));
    await expect(page.getByText("House recommendation")).toHaveCount(0);
  });

  test("reorder items with the buttons: the order survives a reload and shows on the public menu", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    for (const n of ["Item X", "Item Y", "Item Z"]) await addItem(owner, t, cat, n, 1000);
    await page.goto(publicMenuUrl(t));
    await expect(page.locator('ul a[href*="menu/"]')).toHaveCount(3);

    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    // With "All" selected reordering is off (items of different categories would mix).
    await expect(
      page.getByText("Choose one category to change the order of its items."),
    ).toBeVisible();
    await tab(page, "Mains").click();
    await expect(page.getByRole("button", { name: "Move Item X up" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Move Item Z down" })).toBeDisabled();
    await page.getByRole("button", { name: "Move Item Z up" }).click();
    await expect.poll(() => itemNames(page)).toEqual(["Item X", "Item Z", "Item Y"]);
    await page.getByRole("button", { name: "Move Item X down" }).click();
    await expect.poll(() => itemNames(page)).toEqual(["Item Z", "Item X", "Item Y"]);

    await page.reload();
    await tab(page, "Mains").click();
    await expect.poll(() => itemNames(page)).toEqual(["Item Z", "Item X", "Item Y"]);
    await page.goto(publicMenuUrl(t));
    await expect(page.locator('ul a[href*="menu/"]')).toHaveText([/Item Z/, /Item X/, /Item Y/]);
  });

  test("search by name narrows the list and switches reordering off", async ({ page }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    for (const n of ["Apple tart", "Banana split"]) await addItem(owner, t, cat, n, 1000);
    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    await tab(page, "Mains").click();
    await page.getByLabel("Search by name").fill("banan");
    await expect.poll(() => itemNames(page)).toEqual(["Banana split"]);
    await expect(page.getByRole("button", { name: /^Move Banana split/ })).toHaveCount(0);
    await page.getByLabel("Search by name").fill("zzz");
    await expect(page.getByText("No item matches your search.")).toBeVisible();
  });

  test("deleting a never-ordered item says 'Deleted' and removes it from the public menu", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    await addItem(owner, t, cat, "Keepfish", 1000);
    const goneId = await addItem(owner, t, cat, "Gonefish", 1100);
    await page.goto(publicMenuUrl(t));
    await expect(publicRow(page, "Gonefish")).toBeVisible();

    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    await page.getByRole("button", { name: "Edit Gonefish" }).click();
    await dialog(page).getByRole("button", { name: "Delete item" }).click();
    await expect(dialog(page)).toContainText("Delete Gonefish?");
    await dialog(page).getByRole("button", { name: "Delete", exact: true }).click();
    await expect(resultLine(page, "Deleted: Gonefish.")).toBeVisible();
    await expect(itemRow(page, "Gonefish")).toHaveCount(0);
    await expect(itemRow(page, "Keepfish")).toBeVisible();

    await page.goto(publicMenuUrl(t));
    await expect(publicRow(page, "Keepfish")).toBeVisible();
    await expect(publicRow(page, "Gonefish")).toHaveCount(0);
    const row = await serviceDb().from("menu_items").select("id").eq("id", goneId);
    expect(row.data).toEqual([]);
  });

  test("deleting an ordered item archives it: gone from the public menu and the POS, the open order keeps its line", async ({
    page,
    browser,
    baseURL,
  }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    const ordered = await addItem(owner, t, cat, "Orderedfish", 3400);
    await addItem(owner, t, cat, "Otherfish", 1500);
    const { waiter: waiterDb } = await openOrderWith(t, [ordered]);
    await page.goto(publicMenuUrl(t));
    await expect(publicRow(page, "Orderedfish")).toBeVisible();

    const waiterCtx = await browser.newContext({ baseURL });
    const waiter = await waiterCtx.newPage();
    await loginPos(waiter, t, "waiter");
    await waiter.goto(posOrderUrl(t));
    const lines = waiter.getByRole("list", { name: "Order lines" });
    await expect(lines).toContainText("Orderedfish");
    await expect(lines).toContainText(/34,00\slei/);
    await expect(posTile(waiter, "Orderedfish")).toBeEnabled();

    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    await expect(page.getByText("2 items", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Edit Orderedfish" }).click();
    await dialog(page).getByRole("button", { name: "Delete item" }).click();
    await expect(dialog(page)).toContainText("it is archived instead");
    await dialog(page).getByRole("button", { name: "Delete", exact: true }).click();
    await expect(
      resultLine(
        page,
        "Archived (it was ordered before): Orderedfish. It no longer shows on the menu.",
      ),
    ).toBeVisible();
    await expect(itemRow(page, "Orderedfish")).toHaveCount(0);
    await expect(page.getByText("1 item", { exact: true })).toBeVisible();

    await page.goto(publicMenuUrl(t));
    await expect(publicRow(page, "Otherfish")).toBeVisible();
    await expect(publicRow(page, "Orderedfish")).toHaveCount(0);
    await page.goto(`/r/${t.slug}/menu/${ordered}`);
    await expect(page.getByText("Orderedfish")).toHaveCount(0);

    // POS: the archived item is no longer offered, but the existing line and its price are unchanged.
    await waiter.reload();
    await expect(posTile(waiter, "Otherfish")).toBeEnabled();
    await expect(posTile(waiter, "Orderedfish")).toHaveCount(0);
    await expect(lines).toContainText("Orderedfish");
    await expect(lines).toContainText(/34,00\slei/);

    // The row is kept (archived_at set), and a stale POS cannot add it again (POS08, detail "archived").
    const row = await serviceDb()
      .from("menu_items")
      .select("archived_at")
      .eq("id", ordered)
      .single();
    expect(row.data?.archived_at).not.toBeNull();
    const order = await waiterDb.from("orders").select("id").eq("table_id", t.tableId).single();
    const again = await waiterDb.rpc("pos_add_line", {
      p_tenant_id: t.id,
      p_order_id: order.data!.id,
      p_menu_item_id: ordered,
      p_quantity: 1,
      p_note: "",
      p_client_key: crypto.randomUUID(),
    });
    expect(again.error?.message).toBe("unavailable_item");
    expect(again.error?.details).toContain("archived");
    await waiterCtx.close();
  });
});
