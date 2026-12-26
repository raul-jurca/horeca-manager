import { expect } from "@playwright/test";
import { test } from "./support/test";
import {
  closeLongAgo,
  ensureReservationSettings,
  expireLongAgo,
  queueEntryJson,
  removeBookings,
  removeQueueEntries,
  reservationJson,
  runErasure,
} from "./erasure-support";
import {
  NAME,
  goToDayOf,
  guestEmail,
  guestPhone,
  insertBooking,
  openBooking,
  openStaffScreen,
} from "./reservations-support";
import {
  MENU_SLUG,
  STAFF,
  guestPhone as queuePhone,
  insertEntry,
  staffLogin,
} from "./queue-support";

// Spec 007 AC 5 and AC 6 (007c): what a guest sees after erasure, and "Erase guest details" for owners and managers.
// Bookings are on e2e-queue (Full plan, staff of every role, no other spec books there), queue entries on e2e-menu
// (no queue spec uses it). The rows are made old on purpose and erased by the real job, run as the database owner.
// The job takes any row 23 hours past its end, so these rows never collide with another spec's fresh ones.
// Rows are removed by id: after erasure the name is initials, which the by-name cleanups would not match.

const SLUG = "e2e-queue";
const bookings: string[] = [];
const entries: string[] = [];

// One test at a time: the desktop and tablet runs of this file share the restaurant, so each project reads its own
// day of the staff list (the day offset below) and the tests of a project do not overlap.
test.describe.configure({ mode: "serial" });

test.beforeAll(() => ensureReservationSettings(SLUG));
test.afterEach(() => {
  removeBookings(bookings.splice(0));
  removeQueueEntries(entries.splice(0));
});

/** Days ahead for the staff list, one per project, so two projects never read the same day. */
const dayOffset = (project: string) => (project === "tablet" ? 4 : 3);

test.describe("the guest links after erasure", () => {
  test("a booking that ended: the link says so, shows no details, and the calendar file is 404", async ({
    page,
    request,
  }) => {
    const name = `${NAME} Ended Link`;
    const phone = guestPhone();
    const email = guestEmail("ended");
    const { id, token } = await insertBooking({
      slug: SLUG,
      startsAt: new Date(Date.now() - 30 * 3_600_000),
      name,
      table: null,
      // a request nobody answered: it needs no table, and the job erases it 23 hours after it ended (spec 007 AC 2)
      status: "requested",
      phone: phone.stored,
      email,
    });
    bookings.push(id);

    runErasure(); // the other project's run may have done it first: either way it is erased now

    await page.goto(`/r/${SLUG}/book/${token}`);
    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toHaveText("This booking has ended.");
    const main = page.locator("main:has(#booking-title)");
    await expect(main).toContainText("E2E Queue"); // the restaurant's name
    await expect(main.getByRole("link", { name: "Add to calendar" })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Cancel booking" })).toHaveCount(0);
    await expect(main.getByText("Name", { exact: true })).toHaveCount(0);
    await expect(main).not.toContainText("Ended Link");
    // never indexed, no referrer (spec 004 AC 7 still holds)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    const ics = await request.get(`/r/${SLUG}/book/${token}/calendar.ics`);
    expect(ics.status()).toBe(404);

    // nothing personal is left in the row
    const json = reservationJson(id);
    expect(json).toContain('"erased_at":"');
    for (const secret of [name, phone.stored, email, "Ended Link"]) {
      expect(json).not.toContain(secret);
    }
  });

  test("a queue place that ended: the link says so with the restaurant's name and no details", async ({
    page,
  }) => {
    const phone = queuePhone();
    const { id, token } = await insertEntry({
      slug: MENU_SLUG,
      name: "E2E-Ended",
      party: 3,
      phone: phone.stored,
    });
    entries.push(id);
    expireLongAgo(id);

    runErasure();

    await page.goto(`/r/${MENU_SLUG}/queue/${token}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "This place in the queue has ended.",
    );
    const main = page.locator("main");
    await expect(main).toContainText("E2E Menu Plan");
    await expect(main).not.toContainText("E2E-Ended");
    await expect(main.getByText("Party", { exact: true })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Leave the queue" })).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    const json = queueEntryJson(id);
    expect(json).toContain('"erased_at":"');
    expect(json).not.toContain("E2E-Ended");
    expect(json).not.toContain(phone.stored);
  });
});

test.describe("staff", () => {
  test("the day list shows the initials of an erased booking, and no phone or note", async ({
    page,
  }, testInfo) => {
    const name = `${NAME} Initials`;
    const start = new Date(Date.now() + dayOffset(testInfo.project.name) * 86_400_000);
    const { id } = await insertBooking({
      slug: SLUG,
      startsAt: start,
      name,
      table: null,
      status: "cancelled",
      phone: guestPhone().stored,
    });
    bookings.push(id);
    closeLongAgo(id);
    runErasure();

    await staffLogin(page, STAFF.manager, SLUG);
    await openStaffScreen(page, SLUG);
    await goToDayOf(page, start);
    const row = page.getByTestId("booking-row");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("E. R.");
    await expect(row).not.toContainText("Initials");
    await row.click();
    const panel = page.getByTestId("detail-panel");
    await expect(panel).toContainText("This guest's details were erased.");
    await expect(panel.getByRole("link")).toHaveCount(0);
    // an erased booking has nothing left to erase
    await expect(panel.getByRole("button", { name: "Erase guest details" })).toHaveCount(0);
  });

  test("a manager erases an ended booking; its link then says it has ended; a waiter has no button", async ({
    page,
    browser,
    baseURL,
  }, testInfo) => {
    const name = `${NAME} ByHand`;
    const start = new Date(Date.now() + dayOffset(testInfo.project.name) * 86_400_000);
    const phone = guestPhone();
    const { id, token } = await insertBooking({
      slug: SLUG,
      startsAt: start,
      name,
      table: null,
      status: "cancelled",
      phone: phone.stored,
      email: null,
      channel: "phone",
    });
    bookings.push(id);

    // a waiter sees the booking but not the button
    const waiter = await browser.newContext({ baseURL, viewport: testInfo.project.use.viewport });
    const waiterPage = await waiter.newPage();
    await staffLogin(waiterPage, STAFF.waiter, SLUG);
    await openStaffScreen(waiterPage, SLUG);
    await goToDayOf(waiterPage, start);
    const waiterPanel = await openBooking(waiterPage, name);
    await expect(waiterPanel).toContainText(phone.stored);
    await expect(waiterPanel.getByRole("button", { name: "Erase guest details" })).toHaveCount(0);
    await waiter.close();

    // a manager erases it, after confirming
    await staffLogin(page, STAFF.manager, SLUG);
    await openStaffScreen(page, SLUG);
    await goToDayOf(page, start);
    const panel = await openBooking(page, name);
    await panel.getByRole("button", { name: "Erase guest details" }).click();
    const dialog = page.getByRole("dialog", { name: "Erase guest details" });
    await expect(dialog).toContainText(
      "Erase this guest's name, phone and email now? This can't be undone.",
    );
    await dialog.getByRole("button", { name: "Back" }).click();
    await expect(dialog).toBeHidden();
    expect(reservationJson(id)).toContain(phone.stored); // "Back" erased nothing

    await panel.getByRole("button", { name: "Erase guest details" }).click();
    await dialog.getByRole("button", { name: "Erase guest details" }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByTestId("booking-row")).toContainText("E. R.");
    await expect(page.getByTestId("detail-panel")).toContainText(
      "This guest's details were erased.",
    );
    const json = reservationJson(id);
    expect(json).not.toContain(phone.stored);
    expect(json).not.toContain("ByHand");

    // the guest's link now says it has ended
    await page.goto(`/r/${SLUG}/book/${token}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This booking has ended.");
  });
});
