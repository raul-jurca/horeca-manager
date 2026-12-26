import { expect } from "@playwright/test";
import { test } from "./support/test";
import { Cleanup } from "./support/invites";
import { clientFor } from "./support/staff";
import {
  addCategory,
  addItem,
  centre,
  createCategoryUi,
  dialog,
  expectTabOrder,
  menuAdminUrl,
  openManagePage,
  publicMenuUrl,
  resultLine,
  tab,
  tabs,
  tenantWith,
} from "./support/manage-menu";

// Spec 006 AC 9: categories (create, rename, station, reorder with buttons and by dragging, delete empty, refuse
// non-empty). Every test builds its own restaurant.
test.describe.configure({ timeout: 90_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

test.describe("categories", () => {
  test("create, rename, set the station and delete an empty category", async ({ page }) => {
    const t = await tenantWith(cleanup);
    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    await expect(page.getByText("No categories yet. Add one to start your menu.")).toBeVisible();
    await expect(page.getByRole("button", { name: "New item" })).toBeDisabled();

    await createCategoryUi(page, "Starters");
    await expect(resultLine(page, "Category Starters saved.")).toBeVisible();
    await expect(tab(page, "Starters")).toBeVisible();
    await expect(page.getByRole("button", { name: "New item" })).toBeEnabled();

    // Rename and move to the bar.
    await tab(page, "Starters").click();
    await page.getByRole("button", { name: "Edit category" }).click();
    const d = dialog(page);
    await d.getByLabel("Category name").fill("Cocktails");
    await d.getByLabel("Prepared at").selectOption({ label: "Bar" });
    await expect(d.getByText("Changing it affects only lines added from now on.")).toBeVisible();
    await d.getByRole("button", { name: "Save", exact: true }).click();
    await expect(resultLine(page, "Category Cocktails saved.")).toBeVisible();
    await expect(tab(page, "Cocktails")).toBeVisible();
    await expect(tab(page, "Starters")).toHaveCount(0);
    await expect(page.locator("p").filter({ hasText: /^Cocktails\s*Bar$/ })).toBeVisible();

    // Delete the empty category.
    await tab(page, "Cocktails").click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await dialog(page).getByRole("button", { name: "Delete", exact: true }).click();
    await expect(resultLine(page, "Category Cocktails deleted.")).toBeVisible();
    await expect(tab(page, "Cocktails")).toHaveCount(0);
  });

  test("a category with items cannot be deleted: 'Move or delete its items first'", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    await addItem(owner, t, cat, "Steak", 5500);
    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");

    await tab(page, "Mains").click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const d = dialog(page);
    await d.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(d).toContainText("Move or delete its items first.");
    await d.getByRole("button", { name: "Cancel" }).click();
    await expect(tab(page, "Mains")).toBeVisible();
    await page.reload();
    await expect(tab(page, "Mains")).toBeVisible();
  });

  test("a blank category name is refused in the form", async ({ page }) => {
    const t = await tenantWith(cleanup);
    await openManagePage(page, t, "manager", menuAdminUrl(t), "Menu");
    await page.getByRole("button", { name: "New category" }).click();
    await dialog(page).getByLabel("Category name").fill("  ");
    await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog(page).getByText("Type a name.")).toBeVisible();
  });

  test("reorder with the up and down buttons; the order survives a reload and shows on the public menu", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    for (const name of ["Alpha", "Bravo", "Charlie"]) {
      const c = await addCategory(owner, t, name);
      await addItem(owner, t, c, `${name} dish`, 1000);
    }
    await page.goto(publicMenuUrl(t)); // prime the cache with the old order
    await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText("Alpha");

    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    await expectTabOrder(page, ["Alpha", "Bravo", "Charlie"]);

    await tab(page, "Charlie").click();
    await expect(page.getByRole("button", { name: "Move Charlie down" })).toBeDisabled();
    await page.getByRole("button", { name: "Move Charlie up" }).click();
    await expectTabOrder(page, ["Alpha", "Charlie", "Bravo"]);
    await page.getByRole("button", { name: "Move Charlie up" }).click();
    await expectTabOrder(page, ["Charlie", "Alpha", "Bravo"]);
    await expect(page.getByRole("button", { name: "Move Charlie up" })).toBeDisabled();

    await page.reload();
    await expectTabOrder(page, ["Charlie", "Alpha", "Bravo"]);

    await page.goto(publicMenuUrl(t));
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Charlie", "Alpha", "Bravo"]);
  });

  test("reorder by dragging the grip with the mouse", async ({ page }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    const ids: Record<string, string> = {};
    for (const name of ["Alpha", "Bravo", "Charlie"]) ids[name] = await addCategory(owner, t, name);
    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    await expectTabOrder(page, ["Alpha", "Bravo", "Charlie"]);

    const grip = (name: string) => page.locator(`[data-drag-handle="${ids[name]}"]`);
    const from = await centre(grip("Alpha"));
    const to = await centre(grip("Charlie"));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, to.y, { steps: 5 });
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await expect(
      page.getByText(/^Moving Alpha: drop to place it at position 3 of 3/),
    ).toBeVisible();
    await page.mouse.up();
    await expectTabOrder(page, ["Bravo", "Charlie", "Alpha"]);
    await page.reload();
    await expectTabOrder(page, ["Bravo", "Charlie", "Alpha"]);

    // Dropping a grip on its own tab cancels: no move.
    const own = await centre(grip("Bravo"));
    await page.mouse.move(own.x, own.y);
    await page.mouse.down();
    await page.mouse.move(own.x + 4, own.y, { steps: 3 });
    await page.mouse.up();
    await expectTabOrder(page, ["Bravo", "Charlie", "Alpha"]);
  });

  test("reorder by a touch drag on the grip (tablet)", async ({ page }, info) => {
    test.skip(info.project.name !== "tablet", "touch drag needs the touch-enabled tablet project");
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    const ids: Record<string, string> = {};
    for (const name of ["Alpha", "Bravo", "Charlie"]) ids[name] = await addCategory(owner, t, name);
    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    await expectTabOrder(page, ["Alpha", "Bravo", "Charlie"]);

    const from = await centre(page.locator(`[data-drag-handle="${ids.Charlie}"]`));
    const to = await centre(page.locator(`[data-drag-handle="${ids.Alpha}"]`));
    // Real touch events through the browser (Playwright's touchscreen only taps); the page sees pointer events
    // with pointerType "touch".
    const cdp = await page.context().newCDPSession(page);
    const point = (x: number, y: number) => [{ x, y, id: 1 }];
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: point(from.x, from.y),
    });
    for (let i = 1; i <= 8; i++) {
      const x = from.x + ((to.x - from.x) * i) / 8;
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: point(x, to.y),
      });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expectTabOrder(page, ["Charlie", "Alpha", "Bravo"]);
    await page.reload();
    await expectTabOrder(page, ["Charlie", "Alpha", "Bravo"]);
    await expect(tabs(page)).toHaveCount(4);
  });
});
