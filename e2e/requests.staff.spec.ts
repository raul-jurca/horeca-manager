import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { expectStatus } from "./helpers";
import { serviceClient, staffLogin } from "./queue-support";
import {
  COLLEAGUE,
  KITCHEN,
  SERVICE_PLAN,
  SLUG,
  STAFF,
  TABLE,
  askBill,
  askExtras,
  badge,
  callWaiter,
  ensureDish,
  guestStatus,
  lineStatuses,
  openInbox,
  removeMenu,
  reset,
  rowOf,
  seedOrder,
} from "./support/requests";

// Spec 008 part 008c: the "To resolve" inbox, its nav badge and the "Calling" marker on the table map. It runs on
// e2e-queue in the serial queue projects (desktop, then the 10" tablet). Guests have no page in this part: a request is
// made with the service role, as the guest page will make it (support/requests.ts).

test.beforeAll(async () => {
  await ensureDish();
});
test.afterAll(async () => {
  await reset();
  await removeMenu();
});
test.beforeEach(reset);

const inboxPath = `/r/${SLUG}/pos/requests`;

async function signedInPage(
  browser: import("@playwright/test").Browser,
  email: string,
): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await staffLogin(page, email);
  return page;
}

test.describe("the inbox", () => {
  test("lists calls, extras, bills and ready orders oldest first, with the badge and the counts", async ({
    page,
  }) => {
    await seedOrder(TABLE.Q3, { sent: true });
    await callWaiter(TABLE.Q1);
    await askExtras(TABLE.Q2, ["water", "cutlery"]);
    await askBill(TABLE.Q3, "card", true);
    await seedOrder(TABLE.Q4, { ready: true, lines: 2 });

    await staffLogin(page, STAFF.waiter);
    await openInbox(page);

    const titles = page.getByTestId("request-row").getByRole("heading", { level: 3 });
    await expect(titles).toHaveText([
      "Table Q1 is calling",
      "Table Q2 needs Water, Cutlery",
      "Table Q3 asks for the bill",
      "Table Q4's order is ready",
    ]);
    await expect(page.getByTestId("open-count")).toContainText("4");

    // a bill row carries the order total and how the table pays; a ready row its order number and items
    const bill = rowOf(page, "Table Q3 asks for the bill");
    await expect(bill).toContainText("46,50");
    await expect(bill).toContainText("card, separately");
    await expect(rowOf(page, "Table Q4's order is ready")).toContainText("E2E dish");

    // the nav badge is a number with an accessible name, not a dot
    await expect(badge(page)).toContainText("4");
    await expect(page.getByRole("banner").getByText("4 open")).toBeAttached();
    await expect(page.getByRole("link", { name: /^To resolve/ })).toHaveAttribute(
      "aria-current",
      "page",
    );

    // each row action is a touch target of at least 44 px
    for (const button of await rowOf(page, "Table Q1 is calling").getByRole("button").all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });

  test("shows an empty state when there is nothing to resolve", async ({ page }) => {
    await staffLogin(page, STAFF.waiter);
    await openInbox(page);
    await expect(page.getByText("Nothing to resolve")).toBeVisible();
    await expect(badge(page)).toHaveCount(0);
  });

  test("take, then done: the row says who has it, and Recently resolved records it", async ({
    page,
  }) => {
    const id = await callWaiter(TABLE.Q1);
    expect(id).toBeTruthy();
    await staffLogin(page, STAFF.waiter);
    await openInbox(page);

    const row = rowOf(page, "Table Q1 is calling");
    await row.getByRole("button", { name: /I'll take it/ }).click();
    await expect(row.getByText("Taken by you")).toBeVisible();
    // the guest's phone reads it as taken, not as open
    expect(await guestStatus(TABLE.Q1)).toEqual([{ kind: "call", status: "taken" }]);

    await row.getByRole("button", { name: /^Done/ }).click();
    await expect(row).toHaveCount(0);
    const recent = page.getByRole("complementary");
    await expect(recent.getByText("Table Q1 called the waiter").first()).toBeVisible();
    await expect(recent.getByText(/Queue Waiter, in /).first()).toBeVisible();
    expect(await guestStatus(TABLE.Q1)).toEqual([]);
  });

  test("hand to a colleague keeps it taken, now by the colleague; the guest still reads taken", async ({
    page,
    browser,
  }) => {
    await callWaiter(TABLE.Q5);
    await staffLogin(page, STAFF.waiter);
    await openInbox(page);
    const row = rowOf(page, "Table Q5 is calling");
    await row.getByRole("button", { name: /I'll take it/ }).click();
    await expect(row.getByText("Taken by you")).toBeVisible();

    const manager = await signedInPage(browser, STAFF.manager);
    await openInbox(manager);
    await expect(
      rowOf(manager, "Table Q5 is calling").getByText("Taken by Queue Waiter"),
    ).toBeVisible();

    await row.getByRole("button", { name: /Hand to a colleague/ }).click();
    const dialog = page.getByRole("dialog");
    // the owner, the manager and the waiter can take it; the host, kitchen and the caller cannot be chosen
    await expect(dialog.getByRole("button", { name: /Queue Owner/ })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Queue Host/ })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: /Queue Waiter/ })).toHaveCount(0);
    await dialog.getByRole("button", { name: new RegExp(COLLEAGUE.manager) }).click();
    await expect(dialog).toHaveCount(0);

    await expect(row.getByText("Taken by Queue Manager")).toBeVisible();
    // taken, not open: the waiter who handed it over can only finish it now
    await expect(row.getByRole("button", { name: /^Done/ })).toBeVisible();
    await expect(row.getByRole("button", { name: /I'll take it/ })).toHaveCount(0);
    expect(await guestStatus(TABLE.Q5)).toEqual([{ kind: "call", status: "taken" }]);

    // the colleague's screen updates live and offers Hand to a colleague, as the taker
    const theirs = rowOf(manager, "Table Q5 is calling");
    await expect(theirs.getByText("Taken by you")).toBeVisible();
    await expect(theirs.getByRole("button", { name: /Hand to a colleague/ })).toBeVisible();
    await manager.context().close();
  });

  test("a ready order is served from the inbox: every ready line becomes served", async ({
    page,
  }) => {
    const { orderId } = await seedOrder(TABLE.Q4, { ready: true, lines: 2 });
    await staffLogin(page, STAFF.waiter);
    await openInbox(page);
    const row = rowOf(page, "Table Q4's order is ready");
    await expect(row.getByRole("link", { name: /Open order/ })).toHaveAttribute(
      "href",
      new RegExp(`/pos/tables/${TABLE.Q4}$`),
    );
    // no hand-off for a ready order in this phase
    await expect(row.getByRole("button", { name: /Hand to a colleague/ })).toHaveCount(0);
    await row.getByRole("button", { name: /^Served/ }).click();
    await expect(row).toHaveCount(0);
    expect(await lineStatuses(orderId)).toEqual(["served", "served"]);
    await expect(
      page.getByRole("complementary").getByText("Table Q4's order served").first(),
    ).toBeVisible();
  });

  test("Open the bill claims an open bill request and goes to that table's bill", async ({
    page,
  }) => {
    await seedOrder(TABLE.Q3);
    await askBill(TABLE.Q3, "cash", false);
    await staffLogin(page, STAFF.waiter);
    await openInbox(page);
    await rowOf(page, "Table Q3 asks for the bill")
      .getByRole("button", { name: /Open the bill/ })
      .click();
    await page.waitForURL(new RegExp(`/pos/tables/${TABLE.Q3}/bill$`));
    expect(await guestStatus(TABLE.Q3)).toEqual([{ kind: "bill", status: "taken" }]);
  });

  test("Only my tables shows my tables and what was handed to me, with its own count, and is remembered", async ({
    page,
  }) => {
    await seedOrder(TABLE.Q6); // opened by the waiter: Q6 is her table
    await callWaiter(TABLE.Q6);
    await callWaiter(TABLE.Q1); // no order: not hers
    await staffLogin(page, STAFF.waiter);
    await openInbox(page);
    await expect(page.getByTestId("request-row")).toHaveCount(2);
    const toggle = page.getByRole("switch", { name: /Only my tables/ });
    await expect(toggle).toHaveAccessibleName("Only my tables (1)");
    await expect(toggle).not.toBeChecked();

    await toggle.check({ force: true });
    await expect(page.getByTestId("request-row")).toHaveCount(1);
    await expect(rowOf(page, "Table Q6 is calling")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("switch", { name: /Only my tables/ })).toBeChecked();
    await expect(page.getByTestId("request-row")).toHaveCount(1);
  });
});

test.describe("live updates across two devices", () => {
  test("a new request, a take and a done reach the other screen and the badge within seconds", async ({
    page,
    browser,
  }) => {
    await staffLogin(page, STAFF.waiter);
    await openInbox(page);
    const manager = await signedInPage(browser, STAFF.manager);
    await openInbox(manager);
    await expect(page.getByText("Nothing to resolve")).toBeVisible();

    await callWaiter(TABLE.Q2);
    for (const p of [page, manager]) {
      await expect(rowOf(p, "Table Q2 is calling")).toBeVisible({ timeout: 5000 });
      await expect(badge(p)).toContainText("1", { timeout: 5000 });
    }

    await rowOf(page, "Table Q2 is calling")
      .getByRole("button", { name: /I'll take it/ })
      .click();
    const theirs = rowOf(manager, "Table Q2 is calling");
    await expect(theirs.getByText("Taken by Queue Waiter")).toBeVisible({ timeout: 5000 });
    // someone else took it: the manager may only finish it
    await expect(theirs.getByRole("button", { name: /I'll take it/ })).toHaveCount(0);

    // the loser of a race is told who won: the manager's click lands after the waiter's take
    await callWaiter(TABLE.Q1);
    const first = rowOf(page, "Table Q1 is calling");
    await expect(first).toBeVisible({ timeout: 5000 });
    await first.getByRole("button", { name: /I'll take it/ }).click();
    await expect(first.getByText("Taken by you")).toBeVisible();

    await theirs.getByRole("button", { name: /^Done/ }).click();
    await expect(theirs).toHaveCount(0);
    await expect(rowOf(page, "Table Q2 is calling")).toHaveCount(0, { timeout: 5000 });
    await expect(badge(page)).toContainText("1", { timeout: 5000 });
    await manager.context().close();
  });

  test("an order that becomes ready appears without a reload, and leaves when served elsewhere", async ({
    page,
    browser,
  }) => {
    await staffLogin(page, STAFF.waiter);
    await openInbox(page);
    const manager = await signedInPage(browser, STAFF.manager);
    await openInbox(manager);
    await seedOrder(TABLE.Q4, { ready: true });
    await expect(rowOf(page, "Table Q4's order is ready")).toBeVisible({ timeout: 5000 });
    await expect(rowOf(manager, "Table Q4's order is ready")).toBeVisible({ timeout: 5000 });
    await rowOf(manager, "Table Q4's order is ready")
      .getByRole("button", { name: /^Served/ })
      .click();
    await expect(rowOf(page, "Table Q4's order is ready")).toHaveCount(0, { timeout: 5000 });
    await manager.context().close();
  });
});

test.describe("the Calling marker on the table map", () => {
  test("marks tables with an open call or extras request, with icon and word, and opens the inbox at that table", async ({
    page,
  }) => {
    await seedOrder(TABLE.Q3, { sent: true });
    await callWaiter(TABLE.Q1);
    await askExtras(TABLE.Q2, ["napkins"]);
    await askBill(TABLE.Q3, "card", false);
    await staffLogin(page, STAFF.waiter);
    await page.goto(`/r/${SLUG}/pos`);
    await expect(page.getByRole("status").getByText("Live")).toBeVisible();

    const markers = page.getByTestId("calling-marker");
    await expect(markers).toHaveCount(2);
    await expect(
      page.getByRole("link", { name: "Table Q1 is calling. Open the request." }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Table Q2 is calling. Open the request." }),
    ).toBeVisible();
    // a bill request is not a call; its table shows the Bill state of the map instead
    await expect(page.getByRole("link", { name: /Table Q3 is calling/ })).toHaveCount(0);
    for (const marker of await markers.all()) {
      const box = (await marker.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(await marker.locator("svg").count()).toBe(1);
      await expect(marker.getByText("Calling")).toBeVisible();
      // it covers nothing: not the tile it belongs to (seat count, state row), nor any other tile
      for (const tile of await page.getByTestId("map-table").all()) {
        const t = (await tile.boundingBox())!;
        const overlaps =
          box.x < t.x + t.width &&
          t.x < box.x + box.width &&
          box.y < t.y + t.height &&
          t.y < box.y + box.height;
        expect(overlaps, "marker overlaps a table").toBe(false);
      }
    }
    // the tile still shows its own state
    await expect(page.getByTestId("map-table").filter({ hasText: "Q1" })).toHaveAttribute(
      "data-state",
      "free",
    );

    await page.getByRole("link", { name: /Table Q2 is calling/ }).click();
    await page.waitForURL(new RegExp(`/pos/requests\\?table=${TABLE.Q2}$`));
    await expect(rowOf(page, "Table Q2 needs Napkins")).toBeInViewport();
    await expect(rowOf(page, "Table Q2 needs Napkins")).toHaveClass(/border-brand/);
  });

  test("on a dense floor (a table right under another) the marker moves inside its tile and covers no other table", async ({
    page,
  }) => {
    const db = serviceClient();
    const rows = await db
      .from("dining_tables")
      .select("id, pos_x, pos_y, width, height")
      .in("id", [TABLE.Q1, TABLE.Q4]);
    const q1 = rows.data!.find((r) => r.id === TABLE.Q1)!;
    const q4 = rows.data!.find((r) => r.id === TABLE.Q4)!;
    // Q4 directly under Q1, no free row between them
    await db
      .from("dining_tables")
      .update({ pos_x: q1.pos_x, pos_y: q1.pos_y + q1.height })
      .eq("id", TABLE.Q4);
    try {
      await page.setViewportSize({ width: 1024, height: 768 });
      await callWaiter(TABLE.Q1);
      await staffLogin(page, STAFF.waiter);
      await page.goto(`/r/${SLUG}/pos`);
      await expect(page.getByRole("status").getByText("Live")).toBeVisible();
      const marker = page.getByTestId("calling-marker");
      await expect(marker).toHaveCount(1);
      await expect(marker.locator("xpath=..")).toHaveAttribute("data-placement", "inside");
      await expect(marker.getByText("Calling")).toBeVisible();
      const box = (await marker.boundingBox())!;
      for (const label of ["Q2", "Q3", "Q4", "Q5", "Q6"]) {
        const t = (await page.getByTestId("map-table").filter({ hasText: label }).boundingBox())!;
        const overlaps =
          box.x < t.x + t.width &&
          t.x < box.x + box.width &&
          box.y < t.y + t.height &&
          t.y < box.y + box.height;
        expect(overlaps, `marker overlaps ${label}`).toBe(false);
      }
      // the seat count of its own tile stays readable (the marker sits below it)
      const seats = (await page
        .getByTestId("map-table")
        .filter({ hasText: "Q1" })
        .getByText(/seats/)
        .boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(seats.y + seats.height);
      await page.screenshot({ path: "test-results/calling-dense-floor.png" });
    } finally {
      await db
        .from("dining_tables")
        .update({ pos_x: q4.pos_x, pos_y: q4.pos_y })
        .eq("id", TABLE.Q4);
    }
  });

  test("a marker appears and goes out live, as a waiter takes the request", async ({
    page,
    browser,
  }) => {
    await staffLogin(page, STAFF.waiter);
    await page.goto(`/r/${SLUG}/pos`);
    await expect(page.getByRole("status").getByText("Live")).toBeVisible();
    await expect(page.getByTestId("calling-marker")).toHaveCount(0);
    await callWaiter(TABLE.Q1);
    await expect(page.getByTestId("calling-marker")).toHaveCount(1, { timeout: 5000 });
    await expect(badge(page)).toContainText("1", { timeout: 5000 });

    const manager = await signedInPage(browser, STAFF.manager);
    await openInbox(manager);
    await rowOf(manager, "Table Q1 is calling")
      .getByRole("button", { name: /I'll take it/ })
      .click();
    await expect(page.getByTestId("calling-marker")).toHaveCount(0, { timeout: 5000 });
    await manager.context().close();
  });

  test("a host sees no marker and no inbox link on the map", async ({ page }) => {
    await callWaiter(TABLE.Q1);
    await staffLogin(page, STAFF.host);
    await page.goto(`/r/${SLUG}/pos`);
    await expect(page.getByTestId("map-table").first()).toBeVisible();
    await expect(page.getByTestId("calling-marker")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /To resolve/ })).toHaveCount(0);
  });
});

test.describe("who may open it", () => {
  test("a host is refused: 403 for the page, no nav item", async ({ page }) => {
    await staffLogin(page, STAFF.host);
    await expectStatus(page, inboxPath, 403);
    await page.goto(`/r/${SLUG}/pos/queue`);
    await expect(page.getByRole("link", { name: /To resolve/ })).toHaveCount(0);
  });

  test("a kitchen user is refused: 403, and its nav holds the two displays only", async ({
    page,
  }) => {
    await staffLogin(page, KITCHEN.email, KITCHEN.slug);
    await expectStatus(page, `/r/${KITCHEN.slug}/pos/requests`, 403);
    await page.goto(`/r/${KITCHEN.slug}/pos/kitchen`);
    await expect(page.getByRole("link", { name: /To resolve/ })).toHaveCount(0);
  });

  test("owner, manager and waiter open it", async ({ page }) => {
    for (const email of [STAFF.owner, STAFF.manager, STAFF.waiter]) {
      await page.context().clearCookies();
      await staffLogin(page, email);
      await openInbox(page);
    }
  });

  test("a signed-out visitor is sent to the login", async ({ page }) => {
    await page.goto(inboxPath);
    await expect(page).toHaveURL(/\/login\?next=/);
  });
});

test.describe("the plan gate", () => {
  test("a Service plan restaurant has no To resolve item, and the page is 403 (Not in your plan)", async ({
    page,
  }) => {
    await staffLogin(page, SERVICE_PLAN.email, SERVICE_PLAN.slug);
    await page.goto(`/r/${SERVICE_PLAN.slug}/pos`);
    await expect(page.getByRole("link", { name: "POS", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /To resolve/ })).toHaveCount(0);
    await expect(page.getByTestId("calling-marker")).toHaveCount(0);
    await expectStatus(page, `/r/${SERVICE_PLAN.slug}/pos/requests`, 403);
  });
});

test.describe("a closed tenant gate and sign-out are not the inbox's own business", () => {
  test("a waiter of another restaurant gets 403 on this restaurant's inbox", async ({ page }) => {
    await staffLogin(page, SERVICE_PLAN.email, SERVICE_PLAN.slug);
    await expectStatus(page, inboxPath, 403);
  });
});
