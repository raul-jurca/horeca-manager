import { expect } from "@playwright/test";
import { test } from "./support/test";
import { Cleanup } from "./support/invites";
import { refusal } from "./support/staff";
import {
  ALL,
  addAreaDirect,
  addElementDirect,
  addTableDirect,
  areaRows,
  areaTab,
  dialog,
  dragBy,
  isTouch,
  mainAreaId,
  notice,
  openEditor,
  ownerClient,
} from "./support/manage-tables";
import { tenantWith } from "./support/manage-menu";

// Spec 006 AC 14 (areas: create, rename, resize, reorder, delete; max_areas per plan and the fixed cap of 20; an
// area with tables or map elements cannot be deleted). Every test builds its own restaurant.
test.describe.configure({ timeout: 60_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const tabNames = (page: import("@playwright/test").Page) =>
  page
    .getByRole("group", { name: "Area", exact: true })
    .getByRole("button", { name: /\d+$/ })
    .allInnerTexts()
    .then((all) => all.map((s) => s.replace(/\s+\d+\s*$/, "").trim()));

async function addAreaUi(
  page: import("@playwright/test").Page,
  name: string,
  w?: number,
  h?: number,
) {
  await page.getByRole("button", { name: "Add area", exact: true }).click();
  const d = dialog(page);
  await d.getByLabel("Name").fill(name);
  if (w !== undefined) await d.getByLabel("Width (cells)").fill(String(w));
  if (h !== undefined) await d.getByLabel("Height (cells)").fill(String(h));
  await d.getByRole("button", { name: "Add area", exact: true }).click();
}

test.describe("areas", () => {
  test("create an area with a grid size, rename and resize it, reorder it and delete it", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    await openEditor(page, t);
    await expect(page.getByText("Areas 1 of 20")).toBeVisible();

    await addAreaUi(page, "Terrace", 12, 8);
    await expect(notice(page, "Done. Added area Terrace.")).toBeVisible();
    await expect(dialog(page)).toBeHidden();
    // The new area is selected; it is empty.
    await expect(page.getByText("12 × 8")).toBeVisible();
    await expect(page.getByText("This area is empty.")).toBeVisible();
    expect((await areaRows(t)).map((a) => [a.name, a.grid_width, a.grid_height])).toEqual([
      ["Main room", 10, 6],
      ["Terrace", 12, 8],
    ]);
    await expect.poll(() => tabNames(page)).toEqual(["Main room", "Terrace"]);

    // Rename and resize.
    await page.getByRole("button", { name: "Edit area" }).click();
    await dialog(page).getByLabel("Name").fill("Garden");
    await dialog(page).getByLabel("Width (cells)").fill("20");
    await dialog(page).getByLabel("Height (cells)").fill("10");
    await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(notice(page, "Done. Saved area Garden.")).toBeVisible();
    await expect(page.getByText("20 × 10")).toBeVisible();
    expect((await areaRows(t)).find((a) => a.name === "Garden")).toMatchObject({
      grid_width: 20,
      grid_height: 10,
    });

    // Reorder with the buttons: Garden earlier, then later again.
    await page.getByRole("button", { name: "Move area Garden earlier" }).click();
    await expect
      .poll(async () => (await areaRows(t)).map((a) => a.name))
      .toEqual(["Garden", "Main room"]);
    await expect.poll(() => tabNames(page)).toEqual(["Garden", "Main room"]);
    await expect(page.getByRole("button", { name: "Move area Garden earlier" })).toBeDisabled();
    await page.getByRole("button", { name: "Move area Garden later" }).click();
    await expect
      .poll(async () => (await areaRows(t)).map((a) => a.name))
      .toEqual(["Main room", "Garden"]);

    // It survives a reload, in that order.
    await page.reload();
    await expect.poll(() => tabNames(page)).toEqual(["Main room", "Garden"]);

    // Delete the empty area.
    await areaTab(page, "Garden").click();
    await page.getByRole("button", { name: "Delete area" }).click();
    await expect(dialog(page).getByText("The area is removed for good.")).toBeVisible();
    await dialog(page).getByRole("button", { name: "Delete area" }).click();
    await expect(notice(page, "Done. Deleted area Garden.")).toBeVisible();
    await expect(areaTab(page, "Garden")).toHaveCount(0);
    expect((await areaRows(t)).map((a) => a.name)).toEqual(["Main room"]);
  });

  test("reorder by dragging the grip of a tab (mouse or touch)", async ({ page, hasTouch }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    await addAreaDirect(owner, t, "Bar room");
    await addAreaDirect(owner, t, "Cellar");
    await openEditor(page, t);
    await expect.poll(() => tabNames(page)).toEqual(["Main room", "Bar room", "Cellar"]);

    const handles = page.locator("[data-drag-handle]");
    const from = (await handles.nth(2).boundingBox())!;
    const to = (await areaTab(page, "Main room").boundingBox())!;
    await dragBy(
      page,
      handles.nth(2),
      to.x + to.width / 2 - (from.x + from.width / 2),
      to.y + to.height / 2 - (from.y + from.height / 2),
      isTouch(hasTouch),
    );
    await expect
      .poll(async () => (await areaRows(t)).map((a) => a.name))
      .toEqual(["Cellar", "Main room", "Bar room"]);
    await expect.poll(() => tabNames(page)).toEqual(["Cellar", "Main room", "Bar room"]);
  });

  test("the grid size is checked: 4 to 200 cells; shrinking under an item is refused", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    const area = await mainAreaId(t);
    await addTableDirect(owner, t, { areaId: area, label: "R2", x: 8, y: 0 });
    await openEditor(page, t);

    await page.getByRole("button", { name: "Edit area" }).click();
    const d = dialog(page);
    await d.getByLabel("Width (cells)").fill("3");
    await d.getByRole("button", { name: "Save", exact: true }).click();
    await expect(d.getByText("Use a whole number from 4 to 200.")).toBeVisible();
    await d.getByLabel("Width (cells)").fill("201");
    await d.getByRole("button", { name: "Save", exact: true }).click();
    await expect(d.getByText("Use a whole number from 4 to 200.")).toBeVisible();
    await d.getByLabel("Name").fill("");
    await d.getByLabel("Width (cells)").fill("10");
    await d.getByRole("button", { name: "Save", exact: true }).click();
    await expect(d.getByText("Type a name.")).toBeVisible();

    // R2 sits in columns 9-10: a 6-wide grid would leave it outside (MG004 bounds).
    await d.getByLabel("Name").fill("Main room");
    await d.getByLabel("Width (cells)").fill("6");
    await d.getByRole("button", { name: "Save", exact: true }).click();
    await expect(d.getByText("It does not fit inside the area.")).toBeVisible();
    expect((await areaRows(t))[0]).toMatchObject({ grid_width: 10 });
  });
});

test.describe("deleting an area", () => {
  test("an area with tables or map elements cannot be deleted: the dialog says what is in it", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    await openEditor(page, t);
    await page.getByRole("button", { name: "Delete area" }).click();
    const d = dialog(page);
    await expect(
      d.getByText("Main room still has 1 table. Move or remove them first."),
    ).toBeVisible();
    await expect(d.getByRole("button", { name: "Delete area" })).toBeDisabled();
    await d.getByRole("button", { name: "Cancel" }).click();
    await page.reload();
    await expect(areaTab(page, "Main room")).toBeVisible();
    expect((await areaRows(t)).length).toBe(1);
  });

  test("the database refuses it too (MG003) when the page did not know: tables, then map elements", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    const patio = await addAreaDirect(owner, t, "Patio");
    // This page hears nothing from Realtime, so it still shows Patio empty after the changes below.
    await page.routeWebSocket(/realtime/, () => {});
    await openEditor(page, t);
    await areaTab(page, "Patio").click();
    await addTableDirect(owner, t, { areaId: patio, label: "P1", x: 0, y: 0 });
    await page.getByRole("button", { name: "Delete area" }).click();
    const d = dialog(page);
    await expect(d.getByText("The area is removed for good.")).toBeVisible();
    await d.getByRole("button", { name: "Delete area" }).click();
    await expect(d.getByText("Patio still has tables. Move or remove them first.")).toBeVisible();
    await expect(d.getByRole("button", { name: "Delete area" })).toBeDisabled();
    expect((await areaRows(t)).map((a) => a.name)).toContain("Patio");

    // Map elements count too.
    const roof = await addAreaDirect(owner, t, "Roof");
    await addElementDirect(owner, t, {
      areaId: roof,
      kind: "wall",
      x: 0,
      y: 0,
      width: 3,
      height: 1,
    });
    expect(
      await refusal(owner, "manage_delete_area", { p_tenant_id: t.id, p_area_id: roof }),
    ).toMatchObject({ code: "MG003", details: "map_elements" });
    expect(
      await refusal(owner, "manage_delete_area", { p_tenant_id: t.id, p_area_id: patio }),
    ).toMatchObject({ code: "MG003", details: "tables" });
  });
});

test.describe("area limits", () => {
  test("on the Service plan the third area is the last: the button is off with the plan's limit", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "service", ALL);
    await openEditor(page, t);
    await expect(page.getByText("Areas 1 of 3")).toBeVisible();
    await addAreaUi(page, "Second");
    await expect(notice(page, "Done. Added area Second.")).toBeVisible();
    await addAreaUi(page, "Third");
    await expect(notice(page, "Done. Added area Third.")).toBeVisible();
    await expect(page.getByText("Areas 3 of 3")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add area", exact: true })).toBeDisabled();
    await expect(page.getByText("Your plan allows 3 areas.")).toBeVisible();
    expect((await areaRows(t)).length).toBe(3);
  });

  test("a page that did not know the plan limit was reached gets the database's refusal (PL002): 'Your plan allows 3 areas'", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "service", ALL);
    const owner = await ownerClient(t);
    await addAreaDirect(owner, t, "Second");
    await page.routeWebSocket(/realtime/, () => {});
    await openEditor(page, t);
    await expect(page.getByText("Areas 2 of 3")).toBeVisible();
    // Someone else adds the third while this page is open.
    await addAreaDirect(owner, t, "Third");
    await addAreaUi(page, "Fourth");
    await expect(dialog(page).getByText("Not saved. Your plan allows 3 areas.")).toBeVisible();
    expect((await areaRows(t)).length).toBe(3);
    // Straight at the database: PL002 with the detail the message comes from.
    expect(
      await refusal(owner, "manage_upsert_area", {
        p_tenant_id: t.id,
        p_area_id: null,
        p_version: null,
        p_name: "Fifth",
        p_grid_width: 8,
        p_grid_height: 6,
      }),
    ).toMatchObject({ code: "PL002", details: "max_areas" });
  });

  test("on Full the cap is 20 areas: the page shows it, the database refuses the 21st", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const t = await tenantWith(cleanup, "full", ALL);
    const owner = await ownerClient(t);
    for (let i = 2; i <= 20; i++) await addAreaDirect(owner, t, `Room ${i}`, 4, 4);
    await openEditor(page, t);
    await expect(page.getByText("Areas 20 of 20")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add area", exact: true })).toBeDisabled();
    await expect(page.getByText("A restaurant can have at most 20 areas.")).toBeVisible();
    expect(
      await refusal(owner, "manage_upsert_area", {
        p_tenant_id: t.id,
        p_area_id: null,
        p_version: null,
        p_name: "Room 21",
        p_grid_width: 4,
        p_grid_height: 4,
      }),
    ).toMatchObject({ code: "22023", details: "too_many_areas" });
    expect((await areaRows(t)).length).toBe(20);
  });
});
