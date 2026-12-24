import { expect, test, type Browser, type Page } from "@playwright/test";
import { demoLogin } from "./helpers";
import {
  BAR_ITEMS,
  ITEMS,
  TENANT_ID,
  backdateSent,
  cleanTables,
  ensureStationTables,
  login,
  menuTile,
  openE2eMap,
  openOrderAs,
  orderNumber,
  orderUrl,
  seedOrder,
  signedIn,
  stationTable,
  tile,
} from "./pos-support";

// Spec 003 AC 16-20, 30, 33, 34 and amendment 1 (Playwright criteria), the 003b part. Runs in the
// serial `pos` project, all on Barul Vechi. Each test owns one station table (E2E-ST1..ST8), clears
// it first, and finds its own ticket by the table label, because the stations are shared with
// the other POS specs. Rows are written through the UI or the real roles; the service role only
// cleans and back-dates `sent_at`.

const SLUG = "barul-vechi";
const food = ITEMS[SLUG];

async function newPage(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext({ baseURL });
  return context.newPage();
}

/** The kitchen or bar display of the tablet user, live. */
async function openStation(page: Page, station: "kitchen" | "bar") {
  await page.goto(`/r/${SLUG}/pos/${station}`);
  await expect(page.getByRole("status").getByText("Live")).toBeVisible();
}

/** The ticket card of a table. */
const ticketOf = (page: Page, label: string) =>
  page.getByTestId("ticket").filter({ has: page.getByText(label, { exact: true }) });

test.beforeAll(async () => {
  await ensureStationTables();
});

test.describe("station display", () => {
  test("a sent order appears live on the kitchen (food) and the bar (drinks), with number and name", async ({
    page,
    browser,
    baseURL,
  }) => {
    const table = stationTable(1);
    await cleanTables([table.id]);

    const kitchen = await newPage(browser, baseURL);
    await login(kitchen, SLUG, `kitchen@${SLUG}.demo`);
    await openStation(kitchen, "kitchen");
    const bar = await newPage(browser, baseURL);
    await login(bar, SLUG, `kitchen@${SLUG}.demo`);
    await openStation(bar, "bar");
    await expect(ticketOf(kitchen, table.label)).toHaveCount(0);

    // The waiter orders one dish and one drink on the order screen and sends.
    await demoLogin(page, SLUG, "waiter");
    await page.goto(orderUrl(SLUG, table.id));
    await page.getByRole("button", { name: "Open order" }).click();
    await menuTile(page, food.a.name).click();
    await menuTile(page, BAR_ITEMS.beer.name).click();
    await expect(page.getByRole("list", { name: "Order lines" }).getByRole("listitem")).toHaveCount(
      2,
    );
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
    const number = await orderNumber(
      (await signedIn(`waiter@${SLUG}.demo`)
        .then((c) => c.from("orders").select("id").eq("table_id", table.id).single())
        .then((r) => r.data!.id)) as string,
    );

    // No reload on either display: the tickets arrive through Realtime.
    const onKitchen = ticketOf(kitchen, table.label);
    const onBar = ticketOf(bar, table.label);
    await expect(onKitchen).toBeVisible();
    await expect(onBar).toBeVisible();
    await expect(onKitchen).toContainText(`#${number} · Mihai S.`);
    await expect(onBar).toContainText(`#${number} · Mihai S.`);
    await expect(onKitchen).toHaveAttribute("data-column", "new");
    await expect(onKitchen).toContainText(food.a.name);
    await expect(onKitchen).not.toContainText(BAR_ITEMS.beer.name);
    await expect(onBar).toContainText(BAR_ITEMS.beer.name);
    await expect(onBar).not.toContainText(food.a.name);
  });

  test("Start moves a ticket to Preparing, Ready to Ready, and the map shows Attention", async ({
    page,
    browser,
    baseURL,
  }) => {
    const table = stationTable(2);
    await cleanTables([table.id]);
    await seedOrder(SLUG, table.id, [{ id: food.a.id }, { id: food.b.id }], { send: true });

    await login(page, SLUG, `kitchen@${SLUG}.demo`);
    await openStation(page, "kitchen");
    const ticket = ticketOf(page, table.label);
    await expect(ticket).toHaveAttribute("data-column", "new");

    // A second context (a waiter on the map) sees the table change without a reload.
    const waiter = await newPage(browser, baseURL);
    await demoLogin(waiter, SLUG, "waiter");
    await openE2eMap(waiter, SLUG);
    await expect(tile(waiter, table.label)).not.toContainText("Attention");

    await ticket.getByRole("button", { name: `Start ticket, table ${table.label}` }).click();
    await expect(ticket).toHaveAttribute("data-column", "preparing");
    await expect(
      page.getByTestId("column-preparing").getByTestId("ticket").filter({ hasText: table.label }),
    ).toHaveCount(1);
    for (const line of await ticket.getByTestId("ticket-line").all()) {
      await expect(line).toHaveAttribute("data-status", "preparing");
    }

    await ticket.getByRole("button", { name: `Mark ticket ready, table ${table.label}` }).click();
    await expect(ticket).toHaveAttribute("data-column", "ready");
    await expect(
      page.getByTestId("column-ready").getByTestId("ticket").filter({ hasText: table.label }),
    ).toHaveCount(1);
    await expect(tile(waiter, table.label)).toContainText("Attention");
  });

  test("a single line can be started and made ready on its own", async ({ page }) => {
    const table = stationTable(3);
    await cleanTables([table.id]);
    await seedOrder(SLUG, table.id, [{ id: food.a.id }, { id: food.b.id }], { send: true });

    await login(page, SLUG, `kitchen@${SLUG}.demo`);
    await openStation(page, "kitchen");
    const ticket = ticketOf(page, table.label);
    await ticket.getByRole("button", { name: `Start ${food.a.name}` }).click();
    await expect(
      ticket.getByTestId("ticket-line").filter({ hasText: food.a.name }),
    ).toHaveAttribute("data-status", "preparing");
    await expect(
      ticket.getByTestId("ticket-line").filter({ hasText: food.b.name }),
    ).toHaveAttribute("data-status", "sent");
    // The ticket follows its least advanced line.
    await expect(ticket).toHaveAttribute("data-column", "new");
    await ticket.getByRole("button", { name: `Ready ${food.a.name}` }).click();
    await expect(
      ticket.getByTestId("ticket-line").filter({ hasText: food.a.name }),
    ).toHaveAttribute("data-status", "ready");
  });

  test("Handed over removes the ticket, Recall lists it and Put back returns it", async ({
    page,
  }) => {
    const table = stationTable(4);
    await cleanTables([table.id]);
    await seedOrder(SLUG, table.id, [{ id: food.a.id }], { send: true });

    await login(page, SLUG, `kitchen@${SLUG}.demo`);
    await openStation(page, "kitchen");
    const ticket = ticketOf(page, table.label);
    await ticket.getByRole("button", { name: `Mark ticket ready, table ${table.label}` }).click();
    await expect(ticket).toHaveAttribute("data-column", "ready");

    await ticket.getByRole("button", { name: `Hand over ticket, table ${table.label}` }).click();
    await expect(ticket).toHaveCount(0);

    await page.getByRole("button", { name: /^Recall \(\d+\)$/ }).click();
    const recalled = page.getByTestId("recall-ticket").filter({ hasText: table.label });
    await expect(recalled).toBeVisible();
    await recalled.getByRole("button", { name: `Put back ticket, table ${table.label}` }).click();
    await expect(recalled).toHaveCount(0);
    await expect(ticketOf(page, table.label)).toHaveAttribute("data-column", "ready");
  });

  test("a manager voids a sent line: struck through with Voided on the ticket", async ({
    page,
    browser,
    baseURL,
  }) => {
    const table = stationTable(5);
    await cleanTables([table.id]);
    await seedOrder(SLUG, table.id, [{ id: food.a.id }, { id: food.b.id }], { send: true });

    const kitchen = await newPage(browser, baseURL);
    await login(kitchen, SLUG, `kitchen@${SLUG}.demo`);
    await openStation(kitchen, "kitchen");
    const ticket = ticketOf(kitchen, table.label);
    await expect(ticket).toBeVisible();

    await demoLogin(page, SLUG, "manager");
    await page.goto(orderUrl(SLUG, table.id));
    const row = page
      .getByRole("list", { name: "Order lines" })
      .getByRole("listitem")
      .filter({ hasText: food.a.name });
    await row.getByRole("button", { name: "Void" }).click();
    const dialog = page.getByRole("dialog", { name: "Void item" });
    await dialog.getByLabel("Reason (required)").fill("guest changed mind");
    await dialog.getByRole("button", { name: "Void item" }).click();

    // Live, without a reload on the kitchen display.
    const voided = ticket.getByTestId("ticket-line").filter({ hasText: food.a.name });
    await expect(voided).toHaveAttribute("data-status", "voided");
    await expect(voided.getByText("Voided", { exact: true })).toBeVisible();
    await expect(voided.getByText(food.a.name)).toHaveClass(/line-through/);
    await expect(
      ticket.getByTestId("ticket-line").filter({ hasText: food.b.name }),
    ).toHaveAttribute("data-status", "sent");
  });

  test("a ticket sent more than 15 minutes ago is Late", async ({ page }) => {
    const table = stationTable(6);
    await cleanTables([table.id]);
    const { orderId } = await seedOrder(SLUG, table.id, [{ id: food.a.id }], { send: true });

    await login(page, SLUG, `kitchen@${SLUG}.demo`);
    await openStation(page, "kitchen");
    const ticket = ticketOf(page, table.label);
    await expect(ticket).toHaveAttribute("data-late", "false");
    await expect(ticket.getByText("Late", { exact: true })).toHaveCount(0);

    await backdateSent(orderId, 25);
    await page.reload();
    await expect(page.getByRole("status").getByText("Live")).toBeVisible();
    await expect(ticket).toHaveAttribute("data-late", "true");
    await expect(ticket.getByText("Late", { exact: true })).toBeVisible();
    await expect(ticket).toContainText(/2\d min/);

    // Ready is never late.
    await ticket.getByRole("button", { name: `Mark ticket ready, table ${table.label}` }).click();
    await expect(ticket).toHaveAttribute("data-late", "false");
  });

  test("the summary line counts the tickets and the oldest waiting minutes", async ({ page }) => {
    const table = stationTable(7);
    await cleanTables([table.id]);
    const { orderId } = await seedOrder(SLUG, table.id, [{ id: food.a.id }], { send: true });
    await backdateSent(orderId, 7);

    await login(page, SLUG, `kitchen@${SLUG}.demo`);
    await openStation(page, "kitchen");
    await expect(ticketOf(page, table.label)).toBeVisible();

    // Other specs share the kitchen, so the numbers come from the board itself.
    const summary = page.getByTestId("station-summary");
    await expect(summary).toHaveText(/^\d+ tickets? · oldest waiting \d+ min$/);
    const oldest = Number(/oldest waiting (\d+) min/.exec((await summary.textContent()) ?? "")![1]);
    expect(oldest).toBeGreaterThanOrEqual(7);
    await expect
      .poll(async () => {
        const n = await page.getByTestId("ticket").count();
        return (
          (await summary.textContent()) ===
          `${n} ${n === 1 ? "ticket" : "tickets"} · ${(await summary.textContent())!.split(" · ")[1]}`
        );
      })
      .toBe(true);

    // Everything on the board ready: nothing is waiting. Only this ticket is ours to move.
    await ticketOf(page, table.label)
      .getByRole("button", { name: `Mark ticket ready, table ${table.label}` })
      .click();
    await expect(ticketOf(page, table.label)).toHaveAttribute("data-column", "ready");
    await expect(summary).toHaveText(/^\d+ tickets? · (nothing waiting|oldest waiting \d+ min)$/);
  });
});

test.describe("station display: host and order numbers", () => {
  test("a host sees View only, no write buttons, and a direct call fails with 42501", async ({
    page,
  }) => {
    const table = stationTable(8);
    await cleanTables([table.id]);
    const { orderId } = await seedOrder(SLUG, table.id, [{ id: food.a.id }], { send: true });

    await login(page, SLUG, `host@${SLUG}.demo`);
    await openStation(page, "kitchen");
    await expect(page.getByText("View only", { exact: true })).toBeVisible();
    const ticket = ticketOf(page, table.label);
    await expect(ticket).toBeVisible();
    await expect(ticket.getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Start|^Mark ticket|^Hand over/ })).toHaveCount(
      0,
    );

    const host = await signedIn(`host@${SLUG}.demo`);
    const res = await host.rpc("pos_set_ticket_status", {
      p_tenant_id: TENANT_ID[SLUG],
      p_order_id: orderId,
      p_send_batch: 1,
      p_station: "kitchen",
      p_status: "preparing",
    });
    expect(res.error?.code).toBe("42501");
    // Nothing moved.
    await expect(ticket).toHaveAttribute("data-column", "new");
  });

  test("two orders opened in a row get numbers one apart; the order screen shows #N and the opener", async ({
    page,
  }) => {
    const first = stationTable(1);
    const second = stationTable(2);

    // Numbers come from one counter per tenant, so another spec opening an order between the two
    // calls would widen the gap. Opening is a few milliseconds; retry the pair if that happened.
    let ids: [string, string] = ["", ""];
    let numbers: [number, number] = [0, 0];
    await expect(async () => {
      await cleanTables([first.id, second.id]);
      const a = await openOrderAs(`waiter@${SLUG}.demo`, SLUG, first.id);
      const b = await openOrderAs(`waiter@${SLUG}.demo`, SLUG, second.id);
      ids = [a, b];
      numbers = [await orderNumber(a), await orderNumber(b)];
      expect(numbers[1] - numbers[0]).toBe(1);
    }).toPass();

    await demoLogin(page, SLUG, "manager");
    for (const [i, table] of [first, second].entries()) {
      await page.goto(orderUrl(SLUG, table.id));
      await expect(page.getByTestId("order-byline")).toHaveText(
        `#${numbers[i]!} · opened by Mihai S.`,
      );
    }
    expect(ids[0]).not.toBe(ids[1]);
  });

  test("the header shows the display name of the signed-in user", async ({ page }) => {
    await demoLogin(page, SLUG, "waiter");
    await page.goto(`/r/${SLUG}/pos/kitchen`);
    await expect(page.getByRole("banner").getByText("Mihai Stan")).toBeVisible();
  });
});
