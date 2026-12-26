import { expect } from "@playwright/test";
import { test } from "./support/test";
import { expectStatus, subdomain } from "./helpers";
import {
  ITEMS,
  TENANT_ID,
  cleanTables,
  login,
  ordersOn,
  seedOrder,
  signedIn,
  tile,
} from "./pos-support";
import {
  NAME,
  SLUG,
  TABLE,
  bookingByName,
  cleanupReservations,
  firstFreeSlot,
  freshPage,
  goToDayOf,
  insertBooking,
  localClock,
  minutesFromNow,
  openBooking,
  openStaffScreen,
  outboxOf,
  radioLabel,
} from "./reservations-support";

// Spec 004 AC 9 to 11 (staff side) on the Barul Vechi fixture. Staff use /pos/reservations with the demo
// accounts of the fixture (waiter, host, manager). The tables 4, 6 and 7 of the Sala mare are theirs:
// no POS spec touches them, and the reservations projects run one test at a time.

const clearTables = () => cleanTables([TABLE["4"], TABLE["6"], TABLE["7"]]);

test.beforeAll(async () => {
  await cleanupReservations();
  await clearTables();
});
test.afterEach(async () => {
  await cleanupReservations();
  await clearTables();
});

const TOO_EARLY = "A no-show can be recorded 15 minutes after the start time.";

test.describe("waiter: create, change table, Arrived, no-show", () => {
  test("creates a booking, changes its table, is refused a too-early no-show and marks Arrived: the order opens", async ({
    page,
  }) => {
    const name = `${NAME} Waiter C`;
    const slot = await firstFreeSlot(SLUG, 2, 5);
    await login(page, SLUG, "waiter@barul-vechi.demo");
    await openStaffScreen(page);

    await page.getByRole("button", { name: "New booking" }).click();
    const form = page.getByRole("dialog", { name: "New booking" });
    await form.getByLabel("Day").fill(slot.day);
    await radioLabel(form, new RegExp(`^${slot.time}`)).click();
    await form.getByRole("textbox", { name: "Name" }).fill(name);
    await form.getByRole("textbox", { name: "Phone" }).fill("+40 722 555 019");
    await form.getByRole("button", { name: "Create booking" }).click();
    await expect(form).toBeHidden();

    // the screen jumps to the booking's day with the booking selected
    const panel = page.getByTestId("detail-panel");
    await expect(panel.getByRole("heading", { name })).toBeVisible();
    await expect(panel).toContainText("Booked");
    await expect(page.getByTestId("notice")).toContainText("Booking created for");
    const created = await bookingByName(name);
    expect(created?.status).toBe("booked");
    expect(created?.table_id).not.toBeNull();

    // change the table to table 4: only free tables that fit are offered
    await panel.getByRole("button", { name: "Change table" }).click();
    const tables = page.getByRole("dialog", { name: "Change table" });
    await expect(tables.getByRole("radio").first()).toBeChecked();
    await radioLabel(tables, /^Table 4 /).click();
    await tables.getByRole("button", { name: "Use this table" }).click();
    await expect(tables).toBeHidden();
    await expect.poll(async () => (await bookingByName(name))?.table_id).toBe(TABLE["4"]);
    await expect(page.getByTestId("booking-row").filter({ hasText: name })).toContainText(
      "Table 4",
    );

    // No-show is not allowed before start + 15 minutes: the refusal is in the panel and nothing changed
    const noShow = panel.getByRole("button", { name: "No-show" });
    await expect(noShow).toHaveAttribute("data-too-early", "true");
    await noShow.click();
    await expect(panel.getByRole("alert")).toContainText(TOO_EARLY);
    expect((await bookingByName(name))?.status).toBe("booked");

    // Arrived: the booking is seated and the waiter lands on the order of that table
    await panel.getByRole("button", { name: "Arrived" }).click();
    await expect(page).toHaveURL(new RegExp(`/pos/tables/${TABLE["4"]}$`));
    expect((await bookingByName(name))?.status).toBe("seated");
    const orders = await ordersOn(TABLE["4"]);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ status: "open", guest_count: 2 });
  });

  test("marks a booking that is 20 minutes late as a no-show", async ({ page }) => {
    const name = `${NAME} Waiter Late`;
    const start = minutesFromNow(-20);
    // The day picker starts at today, so a booking that began yesterday cannot be shown: skip in the 25
    // minutes after local midnight (the rule itself is covered by the pgTAP and unit tests).
    const [h, m] = localClock(new Date()).split(":").map(Number);
    test.skip(h! * 60 + m! < 25, "the booking would start on the previous day");
    await insertBooking({ startsAt: start, name, table: "7" });
    await login(page, SLUG, "waiter@barul-vechi.demo");
    await openStaffScreen(page);
    await goToDayOf(page, start);
    const panel = await openBooking(page, name);
    const noShow = panel.getByRole("button", { name: "No-show" });
    await expect(noShow).not.toHaveAttribute("data-too-early", "true");
    await noShow.click();
    await expect(page.getByTestId("booking-row").filter({ hasText: name })).toHaveAttribute(
      "data-status",
      "no_show",
    );
    expect((await bookingByName(name))?.status).toBe("no_show");
    // a no-show is final: no actions left
    await expect(panel.getByRole("button", { name: "Arrived" })).toHaveCount(0);
  });

  test("Arrived on an occupied table is refused; Change table then seats the party elsewhere", async ({
    page,
  }) => {
    const name = `${NAME} Waiter Busy`;
    const start = minutesFromNow(30);
    await insertBooking({ startsAt: start, name, table: "6" });
    // the previous guests are still at table 6
    await seedOrder(SLUG, TABLE["6"], [{ id: ITEMS[SLUG].a.id }]);
    const before = await ordersOn(TABLE["6"]);
    expect(before).toHaveLength(1);

    await login(page, SLUG, "waiter@barul-vechi.demo");
    await openStaffScreen(page);
    await goToDayOf(page, start);
    const panel = await openBooking(page, name);
    await panel.getByRole("button", { name: "Arrived" }).click();
    await expect(panel.getByRole("alert")).toContainText("Table 6 is still occupied");
    await expect(page).toHaveURL(/\/pos\/reservations$/);
    // nothing moved: still booked, and the party was not attached to the previous guests' order
    expect((await bookingByName(name))?.status).toBe("booked");
    expect(await ordersOn(TABLE["6"])).toEqual(before);

    // the way out: another table, then Arrived
    await panel.getByRole("button", { name: "Change table" }).click();
    const tables = page.getByRole("dialog", { name: "Change table" });
    await radioLabel(tables, /^Table 7 /).click();
    await tables.getByRole("button", { name: "Use this table" }).click();
    await expect(tables).toBeHidden();
    await expect.poll(async () => (await bookingByName(name))?.table_id).toBe(TABLE["7"]);
    await panel.getByRole("button", { name: "Arrived" }).click();
    await expect(page).toHaveURL(new RegExp(`/pos/tables/${TABLE["7"]}$`));
    expect(await ordersOn(TABLE["7"])).toHaveLength(1);
    expect(await ordersOn(TABLE["6"])).toEqual(before);
  });
});

test.describe("host, settings and isolation", () => {
  test("a host's Arrived seats the booking and opens no order", async ({ page }) => {
    const name = `${NAME} Host Arrived`;
    const start = minutesFromNow(30);
    await insertBooking({ startsAt: start, name, table: "6" });
    await login(page, SLUG, "host@barul-vechi.demo");
    await openStaffScreen(page);
    await goToDayOf(page, start);
    const panel = await openBooking(page, name);
    await panel.getByRole("button", { name: "Arrived" }).click();

    await expect(page.getByTestId("notice")).toContainText(
      "Seated at table 6. A waiter opens the order at the table.",
    );
    await expect(page.getByTestId("booking-row").filter({ hasText: name })).toHaveAttribute(
      "data-status",
      "seated",
    );
    // the host stays on the list, and there is no order to open
    await expect(page).toHaveURL(/\/pos\/reservations$/);
    await expect(page.getByRole("link", { name: "Open the table" })).toHaveCount(0);
    expect((await bookingByName(name))?.status).toBe("seated");
    expect(await ordersOn(TABLE["6"])).toHaveLength(0);
  });

  test("only owners and managers see the booking settings", async ({
    page,
    browser,
    baseURL,
    viewport,
  }) => {
    await login(page, SLUG, "waiter@barul-vechi.demo");
    await openStaffScreen(page);
    await expect(page.getByRole("button", { name: "Settings" })).toHaveCount(0);

    const manager = await freshPage(browser, baseURL, viewport);
    try {
      await login(manager.page, SLUG, "manager@barul-vechi.demo");
      await openStaffScreen(manager.page);
      await manager.page.getByRole("button", { name: "Settings" }).click();
      const dialog = manager.page.getByRole("dialog", { name: "Booking settings" });
      await expect(dialog.getByRole("button", { name: "Save settings" })).toBeVisible();
    } finally {
      await manager.close();
    }
  });

  test("another restaurant's staff get a 403 with no bookings on the screen", async ({ page }) => {
    // Barul Vechi staff on the demo restaurant, by path and by subdomain (the session is per origin)
    await login(page, SLUG, "waiter@barul-vechi.demo");
    await expectStatus(page, "/r/bistro/pos/reservations", 403);
    await expect(page.getByRole("heading", { name: "Reservations" })).toHaveCount(0);
    await expect(page.getByTestId("booking-row")).toHaveCount(0);
    await expect(page.getByTestId("request-card")).toHaveCount(0);
    await page.goto(`${subdomain("bistro")}/pos/reservations`);
    await expect(page).toHaveURL(/\/login/);
  });

  test("another restaurant's reservations are invisible and unchangeable through the API too", async () => {
    const waiter = await signedIn("waiter@barul-vechi.demo");
    // RLS: his own restaurant's rows are readable, the demo restaurant's are not
    const own = await waiter.from("reservations").select("id").eq("tenant_id", TENANT_ID[SLUG]);
    const other = await waiter.from("reservations").select("id").eq("tenant_id", TENANT_ID.bistro);
    expect(own.error).toBeNull();
    expect(own.data?.length).toBeGreaterThan(0);
    expect(other.error).toBeNull();
    expect(other.data).toEqual([]);
    // writes: a forbidden error, never a change
    const confirm = await waiter.rpc("reservation_confirm", {
      p_tenant_id: TENANT_ID.bistro,
      p_id: "00000000-0000-0000-0000-000000000000",
      p_table_id: null,
    });
    expect(confirm.error?.message).toBe("forbidden");
    // and a waiter may not change the settings of his own restaurant
    const settings = await waiter.rpc("reservation_update_settings", {
      p_tenant_id: TENANT_ID[SLUG],
      p_duration: 90,
      p_min_lead: 30,
      p_horizon_days: 30,
      p_max_party: 10,
      p_auto_confirm_max: 4,
      p_accepting: true,
    });
    expect(settings.error).not.toBeNull();
  });
});

test.describe("messages and the map", () => {
  test("a staff cancel needs a reason, and the guest's message waits under Messages", async ({
    page,
  }) => {
    const name = `${NAME} Held`;
    const start = minutesFromNow(60 * 30);
    const { id, phone } = await insertBooking({
      startsAt: start,
      name,
      table: "4",
      // the phone channel is a logged stub and always held: an email guest of a real restaurant is sent through
      // Mailpit now that the e2e server has MAILPIT_URL (spec 007 AC 18), so it is not held any more
      channel: "phone",
    });
    await login(page, SLUG, "waiter@barul-vechi.demo");
    await openStaffScreen(page);
    await goToDayOf(page, start);
    const panel = await openBooking(page, name);
    await panel.getByRole("button", { name: "Cancel", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Cancel booking" });

    // the reason is required
    await dialog.getByRole("button", { name: "Cancel booking" }).click();
    await expect(dialog).toContainText("Enter a reason.");
    await dialog
      .getByRole("textbox", { name: "Reason (sent to the guest)" })
      .fill("The kitchen is closed for a private event");
    await dialog.getByRole("button", { name: "Cancel booking" }).click();
    await expect(dialog).toBeHidden();

    // the server knows this message is held (a phone guest), so staff are told to call
    await expect(page.getByTestId("notice")).toContainText(
      `Message not sent. Call the guest: ${phone}`,
    );
    await expect(page.getByTestId("booking-row").filter({ hasText: name })).toHaveAttribute(
      "data-status",
      "cancelled",
    );

    // `deliver` runs after the response: the row turns "held" and shows under Messages
    await expect(async () => {
      await page.reload();
      const row = page.getByTestId("message-row").filter({ hasText: name });
      await expect(row).toHaveCount(1, { timeout: 1_000 });
      await expect(row).toHaveAttribute("data-status", "held", { timeout: 1_000 });
      await expect(row).toContainText("Cancellation");
      await expect(row).toContainText("Held");
      await expect(row.getByRole("link", { name: `Call ${name}: ${phone}` })).toBeVisible();
    }).toPass({ timeout: 30_000 });
    const outbox = await outboxOf(id);
    expect(outbox).toEqual([{ template: "reservation_cancelled", status: "held" }]);
  });

  test("the map badge shows a booking that starts soon and goes away live after a cancel", async ({
    page,
    browser,
    baseURL,
    viewport,
  }) => {
    const name = `${NAME} Badge`;
    const start = minutesFromNow(20);
    await insertBooking({ startsAt: start, name, table: "6" });
    await login(page, SLUG, "waiter@barul-vechi.demo");
    await page.goto(`/r/${SLUG}/pos`);
    await expect(page.getByRole("status").getByText("Live")).toBeVisible();
    const badge = tile(page, "6").getByTestId("reserved-badge");
    await expect(badge).toContainText(`Reserved ${localClock(start)}`);
    await expect(tile(page, "7").getByTestId("reserved-badge")).toHaveCount(0);
    await page.evaluate(() => {
      (globalThis as Record<string, unknown>).__noReload = true;
    });

    // a second browser cancels the booking: that is a reservation event, so the map updates by itself
    const staff = await freshPage(browser, baseURL, viewport);
    try {
      await login(staff.page, SLUG, "waiter@barul-vechi.demo");
      await openStaffScreen(staff.page);
      await goToDayOf(staff.page, start);
      const panel = await openBooking(staff.page, name);
      await panel.getByRole("button", { name: "Cancel", exact: true }).click();
      const dialog = staff.page.getByRole("dialog", { name: "Cancel booking" });
      await dialog
        .getByRole("textbox", { name: "Reason (sent to the guest)" })
        .fill("Guest called");
      await dialog.getByRole("button", { name: "Cancel booking" }).click();
      await expect(dialog).toBeHidden();
    } finally {
      await staff.close();
    }
    await expect(badge).toHaveCount(0);
    expect(await page.evaluate(() => (globalThis as Record<string, unknown>).__noReload)).toBe(
      true,
    );
  });
});
