import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { demoLogin } from "./helpers";
import {
  E2E_STOOL,
  ITEMS,
  cleanTables,
  lineRow,
  menuTile,
  openE2eMap,
  orderUrl,
  ordersOn,
  tile,
} from "./pos-support";

// Spec 003 amendment 3, AC 8: the map draws each room from its data (shapes, bar with stools,
// walls, entrance), every table and stool shows its state in words or an icon, the Salon fits
// at 1280x800 and pans on a phone, hit areas are touch sized, and a stool takes an order.
// Runs in the serial `pos` project. The stool test owns E2E-S1 and clears it first.

const SALON_URL = "/r/bistro/pos";
const STATE_WORDS = /\b(Free|Seated|Bill|Attention)\b/;

async function openSalon(page: Page) {
  await demoLogin(page, "bistro", "waiter");
  await page.goto(SALON_URL);
  // Salon is the first area, so it is shown by default.
  await expect(page.getByRole("region", { name: /Salon/ })).toBeVisible();
  await expect(page.getByRole("status").getByText("Live")).toBeVisible();
}

test.describe("map shapes: 1280x800", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("Salon draws a square, a rectangle, the bar with 5 stools, walls and an entrance", async ({
    page,
  }) => {
    await openSalon(page);
    const tables = page.getByTestId("map-table");
    await expect(tables.and(page.locator('[data-shape="square"]')).first()).toBeVisible();
    await expect(tables.and(page.locator('[data-shape="rectangle"]')).first()).toBeVisible();
    await expect(tables.and(page.locator('[data-shape="stool"]'))).toHaveCount(5);

    const bar = page.locator('[data-testid="map-element"][data-kind="bar"]');
    await expect(bar).toHaveCount(1);
    await expect(bar).toContainText("Bar");
    await expect(
      page.locator('[data-testid="map-element"][data-kind="wall"]').first(),
    ).toBeVisible();
    const entrance = page.locator('[data-testid="map-element"][data-kind="entrance"]');
    await expect(entrance).toHaveCount(1);
    await expect(entrance).toContainText("Entrance");

    // The stools sit along the bar: their centres are right next to the bar counter.
    // The seeded bar is a vertical counter; each stool is one cell from it, within its length.
    await expect(async () => {
      const barBox = (await bar.boundingBox())!;
      for (const label of ["B1", "B2", "B3", "B4", "B5"]) {
        const box = (await tile(page, label).boundingBox())!;
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        expect(cx, `${label} x`).toBeGreaterThan(barBox.x - box.width);
        expect(cx, `${label} x`).toBeLessThan(barBox.x + barBox.width + box.width);
        expect(cy, `${label} y`).toBeGreaterThan(barBox.y);
        expect(cy, `${label} y`).toBeLessThan(barBox.y + barBox.height);
      }
    }).toPass();
  });

  test("the Salon fits without scrolling", async ({ page }) => {
    await openSalon(page);
    const map = page.getByTestId("map-viewport");
    await expect(map).toHaveAttribute("data-pans", "false");
    // The canvas re-lays out once the map is measured, so poll until it settles.
    await expect(async () => {
      const m = await map.evaluate((el) => ({
        sw: el.scrollWidth,
        cw: el.clientWidth,
        sh: el.scrollHeight,
        ch: el.clientHeight,
      }));
      expect(m.sw).toBeLessThanOrEqual(m.cw);
      expect(m.sh).toBeLessThanOrEqual(m.ch);
      // The whole page does not scroll either, so every table is reachable without panning.
      const doc = await page.evaluate<boolean>(
        "document.documentElement.scrollHeight <= window.innerHeight",
      );
      expect(doc).toBe(true);
    }).toPass();
  });

  test("every table and stool shows its state as an icon and an accessible name", async ({
    page,
  }) => {
    await openSalon(page);
    const tables = page.getByTestId("map-table");
    const count = await tables.count();
    expect(count).toBeGreaterThan(5);
    for (let i = 0; i < count; i++) {
      const t = tables.nth(i);
      await expect(t).toHaveAttribute("data-state", /^(free|seated|bill|attention)$/);
      // The accessible name holds the state word (never colour alone) ...
      await expect(t).toHaveAccessibleName(STATE_WORDS);
      // ... and a visible icon sits inside the shape.
      await expect(t.locator("svg").first()).toBeVisible();
    }
  });

  test("each table and stool is a touch target of at least 44x44 px", async ({ page }) => {
    await openSalon(page);
    const tables = page.getByTestId("map-table");
    const count = await tables.count();
    expect(count).toBeGreaterThan(5);
    await expect(async () => {
      for (let i = 0; i < count; i++) {
        const box = (await tables.nth(i).boundingBox())!;
        const name = await tables.nth(i).getAttribute("data-shape");
        expect(box.width, `${name} #${i} width`).toBeGreaterThanOrEqual(44);
        expect(box.height, `${name} #${i} height`).toBeGreaterThanOrEqual(44);
      }
    }).toPass();
  });

  test("a stool (E2E-S1) is opened, ordered on and sent, then shows Seated", async ({ page }) => {
    const stool = E2E_STOOL.bistro;
    await cleanTables([stool]);
    try {
      const { a } = ITEMS.bistro;
      await demoLogin(page, "bistro", "waiter");
      await openE2eMap(page, "bistro");
      await expect(tile(page, "E2E-S1")).toHaveAttribute("data-shape", "stool");
      await expect(tile(page, "E2E-S1")).toHaveAttribute("data-state", "free");

      await page.goto(orderUrl("bistro", stool));
      await expect(page.getByRole("heading", { level: 1, name: "Table E2E-S1" })).toBeVisible();
      await page.getByRole("button", { name: "Open order" }).click();
      await menuTile(page, a.name).click();
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await expect(lineRow(page, a.name).getByText("Sent", { exact: true })).toBeVisible();
      expect(await ordersOn(stool)).toHaveLength(1);

      await openE2eMap(page, "bistro");
      const s1 = tile(page, "E2E-S1");
      await expect(s1).toHaveAttribute("data-state", "seated");
      await expect(s1).toHaveAccessibleName(/Seated/);
    } finally {
      await cleanTables([stool]);
    }
  });
});

test.describe("map shapes: phone 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the Salon pans instead of shrinking", async ({ page }) => {
    await openSalon(page);
    const map = page.getByTestId("map-viewport");
    await expect(map).toHaveAttribute("data-pans", "true");
    await expect(async () => {
      const m = await map.evaluate((el) => ({
        sw: el.scrollWidth,
        cw: el.clientWidth,
        sh: el.scrollHeight,
        ch: el.clientHeight,
      }));
      expect(m.sw > m.cw || m.sh > m.ch).toBe(true);
    }).toPass();
    await expect(map).toHaveCSS("overflow-x", /^(auto|scroll)$/);
    // A unit is not drawn below 44 px: a stool keeps its touch size even on the phone.
    await expect(async () => {
      const box = (await tile(page, "B1").boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }).toPass();
  });
});
