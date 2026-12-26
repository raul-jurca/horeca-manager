/// <reference lib="dom" />
// The browser-side callbacks below (page.evaluate, addInitScript) use DOM types; the rest of e2e/ does not need them.
import { expect, type Page, type TestInfo } from "@playwright/test";
import { test } from "./support/test";
import { demoLogin, unlockManage } from "./helpers";
import {
  ITEMS,
  LOADING_TABLES,
  cleanTables,
  ensureLoadingTables,
  login,
  openE2eMap,
  orderUrl,
  seedOrder,
  tile,
} from "./pos-support";

// Spec 014 AC 24 (the route-wide Vitest test for AC 22 is `app/loading.test.tsx`): reduced motion, layout shift and
// "no skeleton on refresh". No pixel snapshots.

type SkeletonWindow = Window & {
  __skeletonSeen?: string[];
  __shifts?: { value: number; at: number }[];
  __shiftObserver?: PerformanceObserver;
};

// ---------------------------------------------------------------------------------------------------------------
// Reduced motion
// ---------------------------------------------------------------------------------------------------------------

/**
 * Holds one route back so its skeleton stays on screen. The public home page links to `/book`, a route with a
 * `loading.tsx`. In a production build the link's prefetch brings the route's loading shell, so a click shows the
 * skeleton at once and then asks the server for the page with a plain `RSC` request (no prefetch header). That
 * request is the one delayed here, so the skeleton is on screen for `ms` and the test reads its computed style.
 * The prefetch itself is not delayed. This needs the link prefetch, which only a production build does, so the test
 * runs in CI mode (`next build && next start`), as the CONTRIBUTING.md checks do.
 */
async function openHeldBackSkeleton(page: Page, ms: number) {
  await page.route(
    (url) => url.pathname.endsWith("/book"),
    async (route) => {
      const h = route.request().headers();
      const dynamicRequest =
        h["rsc"] === "1" && !h["next-router-prefetch"] && !h["next-router-segment-prefetch"];
      if (dynamicRequest) await new Promise((resolve) => setTimeout(resolve, ms));
      await route.continue();
    },
  );
  const prefetched = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname.endsWith("/book") &&
      Boolean(r.request().headers()["next-router-prefetch"]),
  );
  await page.goto("/r/bistro");
  await prefetched;
  await page.locator('a[href$="/book"]').click();
  await expect(page.getByTestId("loading-region")).toBeVisible();
}

const pulseAnimation = (page: Page) =>
  page
    .locator(".skeleton-pulse")
    .first()
    .evaluate((el) => getComputedStyle(el).animationName);

test.describe("motion", () => {
  test.skip(
    !process.env.CI,
    "The held-back skeleton needs the production build's link prefetch (run with CI=1).",
  );

  test("a skeleton pulses with normal motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openHeldBackSkeleton(page, 3000);
    expect(await pulseAnimation(page)).toBe("hm-skeleton-pulse");
  });

  test("under reduced motion the pulse is off", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openHeldBackSkeleton(page, 3000);
    expect(await pulseAnimation(page)).toBe("none");
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Layout shift
// ---------------------------------------------------------------------------------------------------------------

const MAX_SHIFT = 0.1;

/**
 * Hard-loads `url` in Chromium and sums the `layout-shift` entries without recent input, from navigation start until
 * the content's test id is visible. The observer is registered before any script of the page runs and is buffered;
 * `takeRecords()` flushes entries the browser has not delivered yet.
 */
async function layoutShiftUntilVisible(page: Page, url: string, testId: string): Promise<number> {
  await page.addInitScript(() => {
    const w = window as SkeletonWindow;
    w.__shifts = [];
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
        if (!shift.hadRecentInput) w.__shifts!.push({ value: shift.value, at: shift.startTime });
      }
    });
    observer.observe({ type: "layout-shift", buffered: true } as PerformanceObserverInit);
    w.__shiftObserver = observer;
  });
  await page.goto(url);
  await expect(page.getByTestId(testId)).toBeVisible();
  return page.evaluate(() => {
    const w = window as SkeletonWindow;
    const now = performance.now();
    for (const entry of w.__shiftObserver!.takeRecords()) {
      const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
      if (!shift.hadRecentInput) w.__shifts!.push({ value: shift.value, at: shift.startTime });
    }
    return w.__shifts!.filter((s) => s.at <= now).reduce((sum, s) => sum + s.value, 0);
  });
}

function reportShift(page: string, value: number) {
  console.log(`layout shift, ${page}: ${value.toFixed(4)}`);
  test.info().annotations.push({ type: "layout-shift", description: `${page}: ${value}` });
}

test.describe("layout shift (AC 15, 24)", () => {
  test("public menu (seeded demo bistro)", async ({ page }) => {
    const shift = await layoutShiftUntilVisible(page, "/r/bistro/menu", "menu-content");
    reportShift("public menu", shift);
    expect(shift).toBeLessThanOrEqual(MAX_SHIFT);
  });

  test("POS table map (demo waiter)", async ({ page }) => {
    await demoLogin(page, "bistro", "waiter");
    const shift = await layoutShiftUntilVisible(page, "/r/bistro/pos", "map-viewport");
    reportShift("POS table map", shift);
    expect(shift).toBeLessThanOrEqual(MAX_SHIFT);
  });

  test("/manage stats (demo manager, unlocked)", async ({ page }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page);
    const shift = await layoutShiftUntilVisible(page, "/r/bistro/manage", "stats-content");
    reportShift("/manage stats", shift);
    expect(shift).toBeLessThanOrEqual(MAX_SHIFT);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// No skeleton on a refresh
// ---------------------------------------------------------------------------------------------------------------

/**
 * Records every `[aria-busy="true"]`, loading region or skeleton shape that appears in the page from now on: a node
 * added with one inside it, or `aria-busy` switched on. The page keeps the list in `window.__skeletonSeen`.
 */
async function watchForSkeletons(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as SkeletonWindow).__skeletonSeen = seen;
    const selector =
      '[aria-busy="true"], [data-testid="loading-region"], [data-testid="skeleton"], [data-testid^="skeleton-"]';
    const note = (how: string, el: Element) =>
      seen.push(
        `${how} <${el.tagName.toLowerCase()} data-testid="${el.getAttribute("data-testid")}">`,
      );
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes") {
          if ((record.target as Element).matches(selector))
            note("attribute on", record.target as Element);
          continue;
        }
        record.addedNodes.forEach((node) => {
          if (!(node instanceof Element)) return;
          if (node.matches(selector)) note("added", node);
          node.querySelectorAll(selector).forEach((inner) => note("added inside", inner));
        });
      }
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-busy"],
    });
  });
}

/** Throws when the observer is gone: a full document load during the refresh would wipe it and hide a failure. */
const skeletonsSeen = (page: Page) =>
  page.evaluate(() => {
    const seen = (window as SkeletonWindow).__skeletonSeen;
    if (!seen)
      throw new Error("The skeleton observer is gone: the page was reloaded during the refresh");
    return seen;
  });

/** Proves the observer is not blind: a busy region added and removed is recorded. Then the list is emptied. */
async function checkObserverSeesABusyRegion(page: Page) {
  await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.setAttribute("aria-busy", "true");
    document.body.append(probe);
    probe.remove();
  });
  expect(await skeletonsSeen(page)).toHaveLength(1);
  await page.evaluate(() => ((window as SkeletonWindow).__skeletonSeen!.length = 0));
}

test.describe("no skeleton on a refresh (AC 10, 24)", () => {
  // One table per project and per `--repeat-each` copy: those run side by side in other workers. The two tests of one
  // copy run in order and share its table.
  test.describe.configure({ mode: "serial" });
  const tableFor = (info: TestInfo) =>
    LOADING_TABLES[(info.repeatEachIndex % 4) * 2 + (info.project.name === "tablet" ? 1 : 0)]!;

  test.beforeEach(async ({}, testInfo) => {
    await ensureLoadingTables();
    await cleanTables([tableFor(testInfo).id]);
  });
  test.afterAll(async ({}, testInfo) => {
    await cleanTables([tableFor(testInfo).id]);
  });

  test("the POS map updates in place when another waiter opens an order", async ({
    page,
    browser,
    baseURL,
  }, testInfo) => {
    const table = tableFor(testInfo);
    await demoLogin(page, "bistro", "waiter");
    await openE2eMap(page, "bistro");
    await expect(tile(page, table.label)).toContainText("Free");
    await watchForSkeletons(page);
    await checkObserverSeesABusyRegion(page);

    // A second browser context, signed in as another waiter, opens an order on the table: a real Realtime change.
    const other = await browser.newContext({ baseURL });
    try {
      const b = await other.newPage();
      await demoLogin(b, "bistro", "waiter");
      await b.goto(orderUrl("bistro", table.id));
      await b.getByRole("button", { name: "Open order" }).click();
      await expect(b.getByRole("button", { name: "Send", exact: true })).toBeVisible();
      await expect(tile(page, table.label)).toContainText("Seated");
    } finally {
      await other.close();
    }
    expect(await skeletonsSeen(page)).toEqual([]);
  });

  test("the kitchen display updates in place when a waiter sends an order", async ({
    page,
  }, testInfo) => {
    const table = tableFor(testInfo);
    await login(page, "bistro", "kitchen@bistro.demo");
    await page.goto("/r/bistro/pos/kitchen");
    await expect(page.getByRole("status").getByText("Live")).toBeVisible();
    await watchForSkeletons(page);
    await checkObserverSeesABusyRegion(page);

    // A waiter (a real `waiter` session through the pos_* functions) opens an order and sends a dish: the ticket arrives over Realtime.
    await seedOrder("bistro", table.id, [{ id: ITEMS.bistro.a.id }], { send: true });
    await expect(
      page.getByTestId("ticket").filter({ has: page.getByText(table.label, { exact: true }) }),
    ).toBeVisible();
    expect(await skeletonsSeen(page)).toEqual([]);
  });
});
