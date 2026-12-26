import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import {
  ITEMS,
  TENANT_ID,
  cleanTables,
  ensureStationTables,
  login,
  seedOrder,
  signedIn,
  stationTable,
} from "./pos-support";

// Spec 006 AC 28 and 29 (plan K3, folded into K2): the kitchen role. It lands on its display, can work a ticket
// (start, ready, hand over, recall), and is refused everywhere else, in the browser (403) and in the database
// (42501). Serial `pos` project; Barul Vechi station tables 9 and 10 belong to this file.

const SLUG = "barul-vechi";
const food = ITEMS[SLUG];
const KITCHEN = `kitchen@${SLUG}.demo`;

test.beforeAll(async () => {
  await ensureStationTables({ clean: false }); // pos-station cleans its own tables; never clear them from here
});

const ticketOf = (page: Page, label: string) =>
  page.getByTestId("ticket").filter({ has: page.getByText(label, { exact: true }) });

test.describe("kitchen role", () => {
  test("the demo one-click login lands on /pos/kitchen; the map, orders, queue, reservations and /manage are 403; /pos redirects", async ({
    page,
  }) => {
    await page.goto("/r/bistro/login");
    await page.getByRole("button", { name: "Log in as kitchen" }).click();
    await page.waitForURL(/\/r\/bistro\/pos\/kitchen$/);
    await expect(page.getByRole("status").getByText("Live")).toBeVisible();

    // The header offers the two displays and nothing else; no way back to a table map.
    const nav = page.getByRole("banner");
    await expect(nav.getByRole("link", { name: "Kitchen" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Bar" })).toBeVisible();
    for (const name of ["POS", "Orders", "Reservations", "Queue", "Manage"]) {
      await expect(nav.getByRole("link", { name, exact: true })).toHaveCount(0);
    }
    await expect(page.getByRole("link", { name: /table map/i })).toHaveCount(0);

    for (const path of [
      "/pos/tables",
      `/pos/tables/${stationTable(9).id}`,
      `/pos/tables/${stationTable(9).id}/bill`,
      "/pos/orders",
      "/pos/reservations",
      "/pos/queue",
      "/manage",
      "/manage/staff",
    ]) {
      const res = await page.goto(`/r/bistro${path}`);
      expect(res?.status(), path).toBe(403);
    }

    // /pos itself sends the kitchen to its display.
    await page.goto("/r/bistro/pos");
    await expect(page).toHaveURL(/\/r\/bistro\/pos\/kitchen$/);
    // The bar display and "My account" are open.
    expect((await page.goto("/r/bistro/pos/bar"))?.status()).toBe(200);
    expect((await page.goto("/r/bistro/account"))?.status()).toBe(200);
  });

  test("a kitchen member works a ticket: ready, handed over, recalled", async ({ page }) => {
    const table = stationTable(9);
    await cleanTables([table.id]);
    await seedOrder(SLUG, table.id, [{ id: food.a.id }], { send: true });

    await login(page, SLUG, KITCHEN);
    await expect(page).toHaveURL(new RegExp(`/r/${SLUG}/pos/kitchen$`));
    await expect(page.getByRole("status").getByText("Live")).toBeVisible();
    await expect(page.getByText("View only", { exact: true })).toHaveCount(0);

    const ticket = ticketOf(page, table.label);
    await ticket.getByRole("button", { name: `Start ticket, table ${table.label}` }).click();
    await expect(ticket).toHaveAttribute("data-column", "preparing");
    await ticket.getByRole("button", { name: `Mark ticket ready, table ${table.label}` }).click();
    await expect(ticket).toHaveAttribute("data-column", "ready");
    await ticket.getByRole("button", { name: `Hand over ticket, table ${table.label}` }).click();
    await expect(ticket).toHaveCount(0);
    await page.getByRole("button", { name: /^Recall \(\d+\)$/ }).click();
    const recalled = page.getByTestId("recall-ticket").filter({ hasText: table.label });
    await recalled.getByRole("button", { name: `Put back ticket, table ${table.label}` }).click();
    await expect(ticketOf(page, table.label)).toHaveAttribute("data-column", "ready");
  });

  test("the database refuses a kitchen member everything but the station moves (42501), and shows it no payments or guests", async () => {
    const table = stationTable(10);
    await cleanTables([table.id]);
    const { orderId } = await seedOrder(SLUG, table.id, [{ id: food.a.id }], { send: true });
    const tenant = TENANT_ID[SLUG];
    const kitchen = await signedIn(KITCHEN);

    // Allowed: the four station functions.
    const started = await kitchen.rpc("pos_set_ticket_status", {
      p_tenant_id: tenant,
      p_order_id: orderId,
      p_send_batch: 1,
      p_station: "kitchen",
      p_status: "preparing",
    });
    expect(started.error).toBeNull();

    // Refused: opening an order, serving a line, the sold-out switch, the queue and the bookings.
    const refused = [
      await kitchen.rpc("pos_open_order", {
        p_tenant_id: tenant,
        p_table_id: table.id,
        p_guest_count: 2,
      }),
      await kitchen.rpc("pos_void_line", {
        p_tenant_id: tenant,
        p_line_id: crypto.randomUUID(),
        p_reason: "no",
      }),
      await kitchen.rpc("set_menu_item_available", { p_item_id: food.a.id, p_available: true }),
      await kitchen.rpc("queue_staff_list", { p_tenant_id: tenant }),
      await kitchen.rpc("reservation_cancel", {
        p_tenant_id: tenant,
        p_id: crypto.randomUUID(),
        p_reason: "no",
      }),
      await kitchen.rpc("manage_list_staff", { p_tenant_id: tenant }),
    ];
    for (const res of refused) expect(res.error?.code).toBe("42501");
    const served = await kitchen.rpc("pos_set_line_status", {
      p_tenant_id: tenant,
      p_line_id: crypto.randomUUID(),
      p_status: "served",
    });
    expect(served.error?.code).toBe("42501");

    // Reads: orders yes; payments, bookings and the queue no.
    expect((await kitchen.from("orders").select("id")).data?.length).toBeGreaterThan(0);
    for (const t of ["payments", "payment_lines", "reservations", "queue_entries"]) {
      // No rows: either an empty result (row security) or no column grant at all (42501); never data.
      const res = await kitchen.from(t).select("id");
      if (res.error) expect(res.error.code, t).toBe("42501");
      else expect(res.data, t).toEqual([]);
    }

    // The host's sold-out switch (spec 006 Q-X): the same call is allowed for a host (no change made: already available).
    const host = await signedIn(`host@${SLUG}.demo`);
    const flip = await host.rpc("set_menu_item_available", {
      p_item_id: food.a.id,
      p_available: true,
    });
    expect(flip.error).toBeNull();
  });
});
