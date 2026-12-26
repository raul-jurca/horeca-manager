import { expect } from "@playwright/test";
import { test } from "./support/test";
import { emailLogin } from "./helpers";
import {
  MENU_SLUG,
  NAME,
  SLUG,
  cleanupReservations,
  insertBooking,
  linkTitle,
  minutesFromNow,
} from "./reservations-support";

// Spec 004 AC 4 and AC 7: a restaurant on the Menu plan has no reservations (the guest page and the staff screen
// say "Not in your plan"), but a booking that already exists keeps its private link, so the guest can still read
// it and cancel. e2e-menu is a fixture on a fixed plan; its booking is created directly and removed afterwards.

test.beforeAll(() => cleanupReservations(MENU_SLUG));
test.afterEach(() => cleanupReservations(MENU_SLUG));

const NOT_IN_PLAN = { name: "Not in your plan" };

test.describe("reservations on the Menu plan", () => {
  test("the booking page and the staff screen are not in the plan, and the public page has no Book link", async ({
    page,
  }) => {
    await page.goto(`/r/${MENU_SLUG}/book`);
    await expect(page.getByRole("heading", NOT_IN_PLAN)).toBeVisible();
    await expect(page.getByRole("button", { name: "More guests" })).toHaveCount(0);

    await page.goto(`/r/${MENU_SLUG}`);
    await expect(page.getByRole("link", { name: "Book a table" })).toHaveCount(0);
    // the same page of a Full-plan restaurant offers it
    await page.goto(`/r/${SLUG}`);
    await expect(page.getByRole("link", { name: "Book a table" })).toBeVisible();

    await emailLogin(page, MENU_SLUG, "waiter@e2e-menu.test", "path", /\/r\/e2e-menu\/(?!login)/);
    await page.goto(`/r/${MENU_SLUG}/pos/reservations`);
    await expect(page.getByRole("heading", NOT_IN_PLAN)).toBeVisible();
    await expect(page.getByTestId("booking-row")).toHaveCount(0);
  });

  test("an existing booking's private link still works: read, calendar file, cancel", async ({
    page,
    request,
  }) => {
    const name = `${NAME} Menu Plan`;
    const { token } = await insertBooking({
      slug: MENU_SLUG,
      startsAt: minutesFromNow(60 * 30),
      name,
      table: "M1",
    });
    const link = `/r/${MENU_SLUG}/book/${token}`;

    await page.goto(link);
    await expect(linkTitle(page)).toHaveText("Your booking is confirmed");
    const ics = await request.get(`${link}/calendar.ics`);
    expect(ics.status()).toBe(200);
    expect(ics.headers()["content-type"]).toContain("text/calendar");

    await page.getByRole("button", { name: "Cancel booking" }).click();
    await page
      .getByRole("group", { name: "Cancel this booking?" })
      .getByRole("button", { name: "Cancel booking" })
      .click();
    await expect(linkTitle(page)).toHaveText("Your booking is cancelled");
  });
});
