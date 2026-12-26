import { expect } from "@playwright/test";
import { test } from "./support/test";
import { Cleanup } from "./support/invites";
import { loginPos } from "./support/staff";
import { watchHydration } from "./support/hydration";
import {
  ALL,
  addAreaDirect,
  addElementDirect,
  addTableDirect,
  areaTab,
  cellOf,
  dialog,
  dragCells,
  elementRows,
  elementTile,
  isTouch,
  mainAreaId,
  moveTableDirect,
  notice,
  openEditor,
  ownerClient,
  panel,
  posCell,
  posMapUrl,
  posTile,
  selectTable,
  tableByLabel,
  tableTile,
  unitOf,
} from "./support/manage-tables";
import { tenantWith } from "./support/manage-menu";

// Spec 006 AC 15 (tables and map elements on a 2D grid: drag with snapping, touch, keyboard, bounds and overlap,
// optimistic version) for the editor at /manage/tables. Every test builds its own restaurant.
test.describe.configure({ timeout: 45_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

// R1 starts at column 2, row 2 (cell 1,1), 2 x 2, in "Main room" (10 x 6).
const R1 = { x: 1, y: 1 };

test.describe("tables and map elements", () => {
  test("add a table and a bar, a wall and an entrance; they persist and the counts follow", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    await openEditor(page, t);
    await expect(page.getByText("Tables 1 of 100")).toBeVisible();
    await expect(page.getByText("Map elements here 0 of 100")).toBeVisible();

    await page.getByRole("button", { name: "Add table" }).click();
    await expect(notice(page, "Done. Added table T1.")).toBeVisible();
    await expect(tableTile(page, "T1")).toBeVisible();
    // The new table is selected, with its panel, and sits in the first free place (never on top of R1).
    await expect(panel(page).getByRole("heading", { name: "Table T1" })).toBeVisible();
    await expect(page.getByText("Tables 2 of 100")).toBeVisible();

    for (const kind of ["bar", "wall", "entrance"] as const) {
      await page.getByRole("button", { name: `Add ${kind}` }).click();
      await expect(notice(page, `Done. Added ${kind}.`)).toBeVisible();
      await expect(elementTile(page, kind)).toBeVisible();
    }
    await expect(page.getByText("Map elements here 3 of 100")).toBeVisible();

    const saved = await tableByLabel(t, "T1");
    expect(saved).toMatchObject({ seats: 2, shape: "square", width: 2, height: 2 });
    expect((await elementRows(t)).map((e) => e.kind).sort()).toEqual(["bar", "entrance", "wall"]);

    await page.reload();
    await expect(tableTile(page, "T1")).toBeVisible();
    await expect(tableTile(page, "R1")).toBeVisible();
    for (const kind of ["bar", "wall", "entrance"] as const) {
      await expect(elementTile(page, kind)).toHaveCount(1);
    }
  });

  test("edit a table in the side panel: label, seats, shape and size are saved", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    await openEditor(page, t);
    await selectTable(page, "R1");
    const p = panel(page);
    await p.getByRole("textbox", { name: /^Label/ }).fill("Window 1");
    await p.getByLabel("Seats").fill("6");
    await p.getByLabel("Shape").selectOption("rectangle");
    await p.getByLabel("Width (cells)").fill("3");
    await p.getByLabel("Height (cells)").fill("2");
    await p.getByRole("button", { name: "Save changes" }).click();
    await expect(notice(page, "Done. Saved Window 1.")).toBeVisible();
    await expect(tableTile(page, "Window 1")).toBeVisible();
    expect(await tableByLabel(t, "Window 1")).toMatchObject({
      seats: 6,
      shape: "rectangle",
      width: 3,
      height: 2,
      pos_x: R1.x,
      pos_y: R1.y,
    });

    // A stool is one cell with one seat (the panel applies the rule before saving).
    await p.getByLabel("Shape").selectOption("stool");
    await expect(p.getByLabel("Seats")).toHaveValue("1");
    await expect(p.getByLabel("Width (cells)")).toHaveValue("1");
    await p.getByRole("button", { name: "Save changes" }).click();
    await expect(notice(page, "Done. Saved Window 1.")).toBeVisible();
    expect(await tableByLabel(t, "Window 1")).toMatchObject({
      seats: 1,
      shape: "stool",
      width: 1,
      height: 1,
    });
  });

  test("a label that another table uses is refused; a size that leaves the area or overlaps is refused", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    const area = await mainAreaId(t);
    await addTableDirect(owner, t, { areaId: area, label: "R2", x: 5, y: 1 });
    await openEditor(page, t);
    await selectTable(page, "R2");
    const p = panel(page);

    await p.getByRole("textbox", { name: /^Label/ }).fill("R1");
    await p.getByRole("button", { name: "Save changes" }).click();
    await expect(notice(page, "Another table already has this label.")).toBeVisible();
    expect(await tableByLabel(t, "R2")).toBeDefined();

    // Back to a free label, then a size that would leave the 10 x 6 grid (x 5 + 7 > 10): MG004 bounds.
    await p.getByRole("textbox", { name: /^Label/ }).fill("R2");
    await p.getByLabel("Shape").selectOption("rectangle");
    await p.getByLabel("Width (cells)").fill("7");
    await p.getByRole("button", { name: "Save changes" }).click();
    await expect(notice(page, "It does not fit inside the area.")).toBeVisible();
    expect(await tableByLabel(t, "R2")).toMatchObject({ width: 2 });

    // 5 wide from x 5 fits the grid; a 5-wide table at x 1 would not clear R1: shrink back, then grow R1 over R2.
    await selectTable(page, "R1");
    await panel(page).getByLabel("Shape").selectOption("rectangle");
    await panel(page).getByLabel("Width (cells)").fill("5");
    await panel(page).getByRole("button", { name: "Save changes" }).click();
    await expect(notice(page, "Another item is already there.")).toBeVisible();
    expect(await tableByLabel(t, "R1")).toMatchObject({ width: 2 });

    // The form checks the numbers before it asks the server.
    await panel(page).getByLabel("Seats").fill("0");
    await panel(page).getByRole("button", { name: "Save changes" }).click();
    await expect(panel(page).getByText("Use a whole number from 1 to 99.")).toBeVisible();
  });

  test("map elements: label, size and delete", async ({ page }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    await openEditor(page, t);
    await page.getByRole("button", { name: "Add bar" }).click();
    await expect(elementTile(page, "bar")).toBeVisible();
    const p = panel(page);
    await p.getByLabel("Label (optional)").fill("Main bar");
    await p.getByLabel("Width (cells)").fill("5");
    await p.getByRole("button", { name: "Save changes" }).click();
    await expect(notice(page, "Done. Saved Main bar.")).toBeVisible();
    await expect(elementTile(page, "bar")).toContainText("Main bar");
    expect((await elementRows(t))[0]).toMatchObject({ kind: "bar", width: 5 });

    await p.getByRole("button", { name: "Delete Main bar" }).click();
    await expect(dialog(page).getByRole("heading", { name: "Delete Main bar?" })).toBeVisible();
    await dialog(page).getByRole("button", { name: "Delete", exact: true }).click();
    await expect(notice(page, "Done. Deleted Main bar.")).toBeVisible();
    await expect(elementTile(page, "bar")).toHaveCount(0);
    expect(await elementRows(t)).toEqual([]);
  });
});

test.describe("moving items", () => {
  test("drag with the mouse snaps to the grid, persists after a reload and shows on the POS map", async ({
    page,
    browser,
    baseURL,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    const area = await mainAreaId(t);
    await addTableDirect(owner, t, { areaId: area, label: "R2", x: 7, y: 3 });
    await openEditor(page, t);

    // 3.3 cells right and 1.2 cells down snap to 3 and 1.
    await dragCells(page, tableTile(page, "R1"), 3.3, 1.2, "mouse");
    await expect.poll(async () => (await tableByLabel(t, "R1"))!.pos_x).toBe(R1.x + 3);
    expect((await tableByLabel(t, "R1"))!.pos_y).toBe(R1.y + 1);
    expect(await cellOf(tableTile(page, "R1"))).toEqual({ x: R1.x + 3, y: R1.y + 1 });
    // Only that table was written.
    expect(await tableByLabel(t, "R2")).toMatchObject({ pos_x: 7, pos_y: 3 });

    await page.reload();
    expect(await cellOf(tableTile(page, "R1"))).toEqual({ x: R1.x + 3, y: R1.y + 1 });

    // The POS map of a waiter draws R2 three cells right of R1 and one cell lower (R1 at 4,2 and R2 at 7,3).
    const ctx = await browser.newContext({ baseURL });
    const pos = await ctx.newPage();
    await loginPos(pos, t, "waiter");
    await pos.goto(posMapUrl(t));
    await expect(posTile(pos, "R1")).toBeVisible();
    await expect(async () => {
      const a = await posCell(pos, "R1");
      const b = await posCell(pos, "R2");
      const unit = a.w / 2;
      expect(Math.round((b.x - a.x) / unit)).toBe(3);
      expect(Math.round((b.y - a.y) / unit)).toBe(1);
    }).toPass();
    await ctx.close();
  });

  test("drag with touch on the tablet persists and snaps back when it cannot go there", async ({
    page,
    hasTouch,
  }) => {
    test.skip(!hasTouch, "touch drag: tablet project only");
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    const area = await mainAreaId(t);
    await addElementDirect(owner, t, {
      areaId: area,
      kind: "wall",
      x: 6,
      y: 0,
      width: 1,
      height: 6,
    });
    await openEditor(page, t);

    await dragCells(page, tableTile(page, "R1"), 2.2, 2.4, isTouch(hasTouch));
    await expect.poll(async () => (await tableByLabel(t, "R1"))!.pos_x).toBe(R1.x + 2);
    expect((await tableByLabel(t, "R1"))!.pos_y).toBe(R1.y + 2);
    await expect(page.getByText(/saved at column 4, row 4\./)).toBeAttached();

    // Onto the wall (column 7): refused before it is sent; the table goes back and nothing is written.
    await dragCells(page, tableTile(page, "R1"), 3, 0, "touch");
    await expect(notice(page, "Another item is already there.")).toBeVisible();
    expect(await cellOf(tableTile(page, "R1"))).toEqual({ x: R1.x + 2, y: R1.y + 2 });
    expect(await tableByLabel(t, "R1")).toMatchObject({ pos_x: R1.x + 2, pos_y: R1.y + 2 });
  });

  test("a drag past the edge stops at the edge of the area; a drop on another item snaps back", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    const area = await mainAreaId(t);
    await addTableDirect(owner, t, { areaId: area, label: "R2", x: 5, y: 1 });
    await openEditor(page, t);

    // 20 cells down and right: clamped inside the 10 x 6 grid, next to R2 it would collide, so go down only.
    await dragCells(page, tableTile(page, "R1"), 0, 20, "mouse");
    await expect.poll(async () => (await tableByLabel(t, "R1"))!.pos_y).toBe(4);
    expect((await tableByLabel(t, "R1"))!.pos_x).toBe(R1.x);

    // Onto R2 (a cell short of its left edge would be free; 4 cells right is on top of it).
    await dragCells(page, tableTile(page, "R2"), -4, 3, "mouse");
    await expect(notice(page, "Another item is already there.")).toBeVisible();
    expect(await tableByLabel(t, "R2")).toMatchObject({ pos_x: 5, pos_y: 1 });
    expect(await cellOf(tableTile(page, "R2"))).toEqual({ x: 5, y: 1 });
  });

  test("the keyboard moves the selected item one cell (Shift: five) and saves once", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    await openEditor(page, t);
    const tile = tableTile(page, "R1");
    await tile.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByText(/moved to column 4, row 3\. Saving soon\./)).toBeAttached();
    await expect.poll(async () => (await tableByLabel(t, "R1"))!.pos_x).toBe(R1.x + 2);
    expect(await tableByLabel(t, "R1")).toMatchObject({ pos_x: R1.x + 2, pos_y: R1.y + 1 });
    await expect(page.getByText(/saved at column 4, row 3\./)).toBeAttached();

    // Shift: five cells, but the grid stops it (R1 is 2 wide in 10: 8 is the last column index).
    await tile.focus();
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(async () => (await tableByLabel(t, "R1"))!.pos_x).toBe(8);
    // At the edge a further key press moves nothing and says so.
    await page.keyboard.press("ArrowRight");
    await expect(page.getByText(/is at the edge of the area\./)).toBeAttached();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    // Leaving the item flushes a pending move at once (no wait for the timer).
    await page.getByRole("button", { name: "Add table" }).focus();
    await expect.poll(async () => (await tableByLabel(t, "R1"))!.pos_x).toBe(5);
  });

  test("a keyboard move onto another item is refused and the item goes back", async ({ page }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    const area = await mainAreaId(t);
    await addTableDirect(owner, t, { areaId: area, label: "R2", x: 3, y: 1 });
    await openEditor(page, t);
    await tableTile(page, "R1").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByText(/it cannot go here, it would overlap something\./)).toBeAttached();
    await expect(notice(page, "Another item is already there.")).toBeVisible();
    expect(await tableByLabel(t, "R1")).toMatchObject({ pos_x: R1.x, pos_y: R1.y });
    expect(await cellOf(tableTile(page, "R1"))).toEqual(R1);
  });

  test("a map element is dragged and saved like a table", async ({ page, hasTouch }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    const area = await mainAreaId(t);
    await addElementDirect(owner, t, {
      areaId: area,
      kind: "bar",
      x: 0,
      y: 5,
      width: 4,
      height: 1,
    });
    await openEditor(page, t);
    await dragCells(page, elementTile(page, "bar"), 3, -2, isTouch(hasTouch));
    await expect.poll(async () => (await elementRows(t))[0]!.pos_x).toBe(3);
    expect((await elementRows(t))[0]).toMatchObject({ pos_x: 3, pos_y: 3 });
  });
});

test.describe("optimistic version", () => {
  test("a drop after someone else moved the table is refused with the reload message and the page reloads", async ({
    page,
    hasTouch,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    await openEditor(page, t);
    const r1 = (await tableByLabel(t, "R1"))!;

    // Someone else moves R1 to (6, 3) while this page is holding it (its refresh is held until the drop settles).
    await dragCells(page, tableTile(page, "R1"), 1, 1, isTouch(hasTouch), async () => {
      await moveTableDirect(owner, t, r1.id, 6, 3);
    });
    await expect(notice(page, "Someone else changed this table; it was reloaded.")).toBeVisible();
    // The page shows the other person's position and the database kept it.
    await expect.poll(() => cellOf(tableTile(page, "R1"))).toEqual({ x: 6, y: 3 });
    expect(await tableByLabel(t, "R1")).toMatchObject({ pos_x: 6, pos_y: 3 });
  });

  test("saving the panel with a stale version is refused with the reload message, then the page catches up", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    // No Realtime for this page (the socket opens and stays silent), so the other editor's change cannot refresh the
    // panel before the save: the panel keeps the version it read.
    await page.routeWebSocket(/realtime/, () => {});
    await openEditor(page, t);
    await selectTable(page, "R1");
    const r1 = (await tableByLabel(t, "R1"))!;
    await moveTableDirect(owner, t, r1.id, 6, 3);
    const p = panel(page);
    await p.getByLabel("Seats").fill("3");
    await p.getByRole("button", { name: "Save changes" }).click();
    await expect(notice(page, "Someone else changed this table; it was reloaded.")).toBeVisible();
    expect(await tableByLabel(t, "R1")).toMatchObject({ seats: 4, pos_x: 6, pos_y: 3 });

    // The refresh that follows the refusal brings in the other person's position; the next save is accepted.
    await expect.poll(() => cellOf(tableTile(page, "R1"))).toEqual({ x: 6, y: 3 });
    await selectTable(page, "R1");
    await panel(page).getByLabel("Seats").fill("3");
    await panel(page).getByRole("button", { name: "Save changes" }).click();
    await expect(notice(page, "Done. Saved R1.")).toBeVisible();
    expect(await tableByLabel(t, "R1")).toMatchObject({ seats: 3, pos_x: 6, pos_y: 3 });
  });
});

test.describe("rendering", () => {
  test("the editor hydrates without warnings", async ({ page }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const noHydrationWarnings = watchHydration(page);
    await openEditor(page, t);
    await expect(tableTile(page, "R1")).toBeVisible();
    // Interactive: the add button works only once the client component hydrated.
    await page.getByRole("button", { name: "Add table" }).click();
    await expect(tableTile(page, "T1")).toBeVisible();
    noHydrationWarnings();
  });

  test("the canvas is a touch-sized grid: a one-cell stool is at least 44 px", async ({ page }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    const area = await mainAreaId(t);
    await addTableDirect(owner, t, {
      areaId: area,
      label: "S1",
      shape: "stool",
      seats: 1,
      x: 6,
      y: 1,
    });
    await openEditor(page, t);
    expect(await unitOf(page)).toBeGreaterThanOrEqual(44);
    const box = (await tableTile(page, "S1").boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  });

  test("another area keeps its own items; the list below the canvas selects them", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    const patio = await addAreaDirect(owner, t, "Patio", 8, 5);
    await addTableDirect(owner, t, { areaId: patio, label: "P1", x: 0, y: 0 });
    await openEditor(page, t);
    await expect(tableTile(page, "R1")).toBeVisible();
    await expect(tableTile(page, "P1")).toHaveCount(0);
    await areaTab(page, "Patio").click();
    await expect(tableTile(page, "P1")).toBeVisible();
    await expect(tableTile(page, "R1")).toHaveCount(0);
    // The same items as a list: pick one, the panel shows it.
    await page.getByText("Everything in this area (1)").click();
    await page
      .getByRole("button", { name: /^Table P1, 2 seats, square/ })
      .first()
      .click();
    await expect(panel(page).getByRole("heading", { name: "Table P1" })).toBeVisible();
  });
});
