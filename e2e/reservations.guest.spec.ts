import { expect } from "@playwright/test";
import { test } from "./support/test";
import { subdomain } from "./helpers";
import { login } from "./pos-support";
import {
  MENU_SLUG,
  NAME,
  SLUG,
  TABLE,
  bookAsGuest,
  bookingByName,
  cleanupReservations,
  daysBetween,
  firstFreeSlot,
  freshPage,
  guestEmail,
  guestPhone,
  insertBooking,
  linkTitle,
  minutesFromNow,
  openStaffScreen,
  outboxOf,
  radioLabel,
} from "./reservations-support";

// Spec 004 AC 4 to 8 (guest side) on the Barul Vechi fixture: it has opening hours, tables of 1 to 10 seats and
// auto-confirm up to 4 guests. The times come from the availability the page itself reads, so nothing depends on
// the time of day. These files run one at a time (the `reservations` projects); each test removes its bookings.

test.beforeAll(async () => {
  await cleanupReservations();
  await cleanupReservations(MENU_SLUG);
});
test.afterEach(async () => {
  await cleanupReservations();
  await cleanupReservations(MENU_SLUG);
});

test.describe("guest booking and the private link", () => {
  test("a guest books, then cancels from a fresh browser by the private link", async ({
    page,
    request,
    browser,
    baseURL,
    viewport,
  }) => {
    const name = `${NAME} Guest A`;
    const phone = guestPhone();
    const slot = await firstFreeSlot(SLUG, 2, 2);

    await bookAsGuest(page, SLUG, slot, 2, {
      name,
      phone: phone.typed,
      email: guestEmail("a"),
      note: "Window table please",
    });
    await expect(page).toHaveURL(new RegExp(`/r/${SLUG}/book/[0-9a-f]{32}$`));
    await expect(linkTitle(page)).toHaveText("Your booking is confirmed");
    const link = new URL(page.url()).pathname;
    const row = await bookingByName(name);
    expect(row?.status).toBe("booked");
    expect(row?.table_id).not.toBeNull();

    // The private page and the calendar file: never indexed, never leaked through a referrer.
    const html = await request.get(link);
    expect(html.status()).toBe(200);
    expect(html.headers()["referrer-policy"]).toBe("no-referrer");
    expect(html.headers()["x-robots-tag"]).toContain("noindex");
    const addToCalendar = page.getByRole("link", { name: "Add to calendar" });
    await expect(addToCalendar).toHaveAttribute("href", `${link}/calendar.ics`);
    const ics = await request.get(`${link}/calendar.ics`);
    expect(ics.status()).toBe(200);
    expect(ics.headers()["content-type"]).toContain("text/calendar");
    expect(ics.headers()["referrer-policy"]).toBe("no-referrer");
    const body = await ics.text();
    expect(body).toContain("BEGIN:VCALENDAR");
    expect(body).toContain("BEGIN:VEVENT");
    // the file never carries the token (it may be shared)
    expect(body).not.toContain(link.split("/").pop()!);

    // A fresh browser has only the link: it sees the booking and cancels it.
    const guest = await freshPage(browser, baseURL, viewport);
    try {
      await guest.page.goto(link);
      await expect(linkTitle(guest.page)).toHaveText("Your booking is confirmed");
      await guest.page.getByRole("button", { name: "Cancel booking" }).click();
      await expect(guest.page.getByText("Cancel this booking?")).toBeVisible();
      await guest.page.getByRole("button", { name: "Keep booking" }).click();
      await expect(guest.page.getByText("Cancel this booking?")).toBeHidden();
      await guest.page.getByRole("button", { name: "Cancel booking" }).click();
      await guest.page
        .getByRole("group", { name: "Cancel this booking?" })
        .getByRole("button", { name: "Cancel booking" })
        .click();
      await expect(linkTitle(guest.page)).toHaveText("Your booking is cancelled");
    } finally {
      await guest.close();
    }
    expect((await bookingByName(name))?.status).toBe("cancelled");
    // a cancelled booking has no calendar file
    expect((await request.get(`${link}/calendar.ics`)).status()).toBe(404);
  });

  test("a large party becomes a request that holds no table", async ({ page }) => {
    const name = `${NAME} Guest Big`;
    const slot = await firstFreeSlot(SLUG, 5, 3);
    await bookAsGuest(page, SLUG, slot, 5, {
      name,
      phone: guestPhone().typed,
      email: guestEmail("big"),
    });
    await expect(linkTitle(page)).toHaveText("Booking request received");
    const row = await bookingByName(name);
    expect(row?.status).toBe("requested");
    expect(row?.table_id).toBeNull();
    expect(row?.party).toBe(5);
  });

  test("a time with no table left for the party is shown as Full and cannot be picked", async ({
    page,
  }) => {
    // Party 10 fits only the table G5 (10 seats), so one booking on it fills the time, whatever the
    // other specs do with the smaller tables.
    const slot = await firstFreeSlot(SLUG, 10, 4);
    await insertBooking({
      startsAt: slot.startsAt,
      party: 10,
      name: `${NAME} Guest Full`,
      table: "G5",
    });

    await page.goto(`/r/${SLUG}/book`);
    const more = page.getByRole("button", { name: "More guests" });
    for (let i = 2; i < 10; i++) await more.click();
    await expect(page.getByTestId("party-value")).toContainText("10");
    await page
      .getByRole("group", { name: "Day" })
      .getByRole("button")
      .nth(daysBetween(slot.today, slot.day))
      .click();
    const full = page.getByRole("button", { name: new RegExp(`^${slot.time}\\s*Full$`) });
    await expect(full).toBeVisible();
    await expect(full).toBeDisabled();
    // the reason is text, and the day still offers other times (a closed or empty day would prove nothing)
    await expect(
      page
        .getByRole("button", { name: /^\d{2}:\d{2}$/ })
        .and(page.locator(":enabled"))
        .first(),
    ).toBeVisible();
  });

  test("the demo restaurant says nothing is sent and prefills a fictional guest; a real one does not", async ({
    page,
  }) => {
    await page.goto("/r/bistro/book");
    await expect(page.getByTestId("demo-notice")).toHaveText(
      "Demo: nothing is sent, don't enter real details",
    );
    await expect(page.locator("#book-name")).not.toHaveValue("");
    await expect(page.locator("#book-phone")).not.toHaveValue("");
    await expect(page.locator("#book-email")).toHaveValue(/@example\.com$/);

    await page.goto(`/r/${SLUG}/book`);
    await expect(page.getByRole("button", { name: "More guests" })).toBeVisible();
    await expect(page.getByTestId("demo-notice")).toHaveCount(0);
    await expect(page.locator("#book-name")).toHaveValue("");
  });

  test("a guest cannot reach the staff screens", async ({ page, request }) => {
    const res = await request.get(`/r/${SLUG}/pos/reservations`, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()["location"]).toMatch(
      new RegExp(`/r/${SLUG}/login\\?next=%2Fpos%2Freservations$`),
    );
    await page.goto(`/r/${SLUG}/manage`);
    await expect(page).toHaveURL(new RegExp(`/r/${SLUG}/login`));
  });

  test("the private link is tenant-bound, by path and by subdomain", async ({ page, request }) => {
    const { token } = await insertBooking({
      startsAt: minutesFromNow(60 * 30),
      name: `${NAME} Guest Iso`,
      table: "7",
    });
    // its own restaurant: path and subdomain
    expect((await request.get(`/r/${SLUG}/book/${token}`)).status()).toBe(200);
    await page.goto(`${subdomain(SLUG)}/book/${token}`);
    await expect(linkTitle(page)).toHaveText("Your booking is confirmed");
    // another restaurant: the same "not found" as an unknown token, by path and by subdomain, and no calendar
    // file. (The page answers HTTP 200 for these, because its loading shell streams first: reported as a defect,
    // so the tests assert what the guest sees and the real 404 of the calendar route.)
    const notFound = (title: string) => page.getByRole("heading", { name: title });
    for (const url of [
      `/r/bistro/book/${token}`,
      `/r/bistro/book/${"0".repeat(32)}`,
      `${subdomain("bistro")}/book/${token}`,
      `/r/${SLUG}/book/${"0".repeat(32)}`,
    ]) {
      await page.goto(url);
      await expect(notFound("Booking not found")).toBeVisible();
      await expect(page.getByText("This link is not valid.")).toBeVisible();
      await expect(page.getByText("Your booking is confirmed")).toHaveCount(0);
      await expect(page.getByText("E2E")).toHaveCount(0); // no name of the booking
    }
    expect((await request.get(`/r/bistro/book/${token}/calendar.ics`)).status()).toBe(404);
    expect((await request.get(`/r/bistro/book/${"0".repeat(32)}/calendar.ics`)).status()).toBe(404);
  });
});

test.describe("staff see what the guest did, live", () => {
  test("a request appears on a waiter's screen without a reload, and Confirm books a table", async ({
    page,
    browser,
    baseURL,
    viewport,
  }) => {
    const name = `${NAME} Guest Req`;
    const slot = await firstFreeSlot(SLUG, 5, 3);
    const staff = await freshPage(browser, baseURL, viewport);
    try {
      await login(staff.page, SLUG, "waiter@barul-vechi.demo");
      await openStaffScreen(staff.page);
      await staff.page.evaluate(() => {
        (globalThis as Record<string, unknown>).__noReload = true;
      });
      const card = staff.page.getByTestId("request-card").filter({ hasText: name });
      await expect(card).toHaveCount(0);

      await bookAsGuest(page, SLUG, slot, 5, {
        name,
        phone: guestPhone().typed,
        email: guestEmail("req"),
        note: "Birthday dinner",
      });
      await expect(linkTitle(page)).toHaveText("Booking request received");
      const link = new URL(page.url()).pathname;

      // Realtime: the second browser updates by itself.
      await expect(card).toHaveCount(1);
      expect(
        await staff.page.evaluate(() => (globalThis as Record<string, unknown>).__noReload),
      ).toBe(true);
      await expect(card).toContainText("Birthday dinner");

      await card.getByRole("button", { name: "Confirm" }).click();
      const dialog = staff.page.getByRole("dialog", { name: "Confirm booking" });
      // only the free tables that fit are offered, the smallest first
      await expect(dialog.getByRole("radio").first()).toHaveAccessibleName(/^Table \d+ \d+ seats$/);
      await radioLabel(dialog, /^Table 6 /).click();
      await dialog.getByRole("button", { name: "Confirm booking" }).click();
      await expect(dialog).toBeHidden();
      await expect(card).toHaveCount(0);

      const row = await bookingByName(name);
      expect(row?.status).toBe("booked");
      expect(row?.table_id).toBe(TABLE["6"]);
      // the guest's page now says confirmed
      await page.goto(link);
      await expect(linkTitle(page)).toHaveText("Your booking is confirmed");
      // a "confirmed" message was written for the guest and is not lost
      await expect
        .poll(async () => (await outboxOf(row!.id)).map((m) => m.template).sort())
        .toEqual(["reservation_confirmed", "reservation_requested"]);
    } finally {
      await staff.close();
    }
  });
});
