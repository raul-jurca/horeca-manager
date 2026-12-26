import { expect } from "@playwright/test";
import { test } from "./support/test";
import { subdomain } from "./helpers";
import { radioLabel, freshPage } from "./reservations-support";
import {
  DARIA,
  DOOR_SLUG,
  SLUG,
  STAFF,
  cleanupQueue,
  eventually,
  fillJoin,
  groupName,
  guestPhone,
  insertEntry,
  joinAsGuest,
  openStaffQueue,
  row,
  setHours,
  setSettings,
  staffLogin,
  isMarked,
  markPage,
} from "./queue-support";

// Spec 005 AC 2 to 6 (guest side) on e2e-queue, which is open around the clock, so nothing depends on the time of
// day. The queue files run one at a time (the `queue` projects) and every test removes its groups. The live page
// polls every 10 s: assertions that wait for a change nudge it with a focus event (never a sleep).

test.beforeAll(async () => {
  await cleanupQueue();
  await setHours(true);
});
test.afterEach(async () => {
  await cleanupQueue();
  await setHours(true);
});

const POSITION = "position";

test.describe("the public card", () => {
  test("shows the wait and the groups waiting, and Join leads to the join page", async ({
    page,
  }) => {
    await insertEntry({ name: groupName("Card") });
    await page.goto(`/r/${SLUG}`);
    const card = page.getByRole("region", { name: "Queue now" });
    await expect(card).toBeVisible();
    await expect(card).toContainText("1 group waiting");
    await expect(card).toContainText(/About .+ for 2|A table is free now|Ask the staff/);
    await card.getByRole("link", { name: "Join the queue" }).click();
    await expect(page).toHaveURL(new RegExp(`/r/${SLUG}/queue$`));
    await expect(page.getByRole("heading", { level: 1, name: "Join the queue" })).toBeVisible();
  });

  test("is hidden when the restaurant is closed, and the join page says so", async ({ page }) => {
    await setHours(false);
    await page.goto(`/r/${SLUG}`);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Queue now" })).toHaveCount(0);

    await page.goto(`/r/${SLUG}/queue`);
    await expect(
      page.getByRole("status").getByText("The queue is closed", { exact: true }),
    ).toBeVisible();
    await expect(page.locator("#queue-name")).toHaveCount(0);
  });

  test("is hidden when the queue is not accepting, and the join page says so", async ({ page }) => {
    await setSettings({ accepting: false });
    await page.goto(`/r/${SLUG}`);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Queue now" })).toHaveCount(0);

    await page.goto(`/r/${SLUG}/queue`);
    await expect(
      page
        .getByRole("status")
        .getByText("The queue is not accepting guests right now", { exact: true }),
    ).toBeVisible();
    await expect(page.locator("#queue-name")).toHaveCount(0);
  });

  test("is not shown on a restaurant whose plan has no queue", async ({ page }) => {
    await page.goto("/r/e2e-menu");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Queue now" })).toHaveCount(0);
  });
});

test.describe("join", () => {
  test("refuses an empty name and a bad phone with a message on the field", async ({ page }) => {
    await page.goto(`/r/${SLUG}/queue`);
    const submit = page.getByRole("button", { name: "Join the queue", exact: true });

    await submit.click();
    await expect(page.getByText("Enter your first name (up to 30 characters).")).toBeVisible();
    await expect(page.locator("#queue-name")).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`/queue$`));

    await page.locator("#queue-name").fill(groupName("Bad"));
    await page.locator("#queue-phone").fill("not a phone");
    await submit.click();
    await expect(page.getByText("Enter a valid phone number: digits, spaces and +.")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/queue$`));
  });

  test("joins, lands on the live page with the place and the estimate, and reopening /queue goes back to it", async ({
    page,
    request,
  }) => {
    const name = groupName("Join");
    const phone = guestPhone();
    await page.goto(`/r/${SLUG}/queue`);
    // the join page shows the estimate, the groups ahead, the phone hint and the area choice
    await expect(page.getByTestId("join-estimate")).not.toBeEmpty();
    await expect(page.getByText("No groups ahead")).toBeVisible();
    await expect(page.getByText("Only so staff can call you if you step away")).toBeVisible();
    await fillJoin(page, { name, phone: phone.typed, party: 3 });
    await page.getByLabel("Where would you like to sit?").selectOption({ label: "Terasa" });
    await page.getByRole("button", { name: "Join the queue", exact: true }).click();

    await expect(page).toHaveURL(new RegExp(`/r/${SLUG}/queue/[0-9a-f]{32}$`));
    const live = new URL(page.url()).pathname;
    await expect(page.getByTestId(POSITION)).toHaveText("1");
    await expect(page.getByTestId("live-estimate")).toHaveText(/~\d|free now|Ask the staff/);
    await expect(page.getByText("You are next")).toBeVisible();
    await expect(page.getByText("3 guests")).toBeVisible();
    await expect(page.getByText(/^Joined at \d\d:\d\d$|^\d\d:\d\d$/).first()).toBeVisible();
    // no push keys on the server: no switch, only the plain advice. CI sets none; a local apps/web/.env.local with
    // VAPID keys would show the switch and fail this and the next test.
    await expect(page.getByText("Keep this page open, we'll show it here")).toBeVisible();
    await expect(page.getByText("Notify me when it's my turn")).toHaveCount(0);
    // the phone is for staff only: it is nowhere on the guest's page
    const text = await page.locator("body").innerText();
    expect(text).not.toContain(phone.stored.slice(-7));

    // the private link answers a plain request too (nothing needs the browser's storage)
    const html = await request.get(live);
    expect(html.status()).toBe(200);

    // a guest who comes back to /queue is sent to the live page they already have
    await page.goto(`/r/${SLUG}/queue`);
    await expect(page).toHaveURL(new RegExp(`${live}$`));
    await expect(page.getByTestId(POSITION)).toHaveText("1");
  });

  test("the join page has no Notify switch without VAPID keys", async ({ page }) => {
    await page.goto(`/r/${SLUG}/queue`);
    await expect(page.locator("#queue-name")).toBeVisible();
    await expect(page.getByRole("switch")).toHaveCount(0);
    await expect(page.getByText("Notify me when it's my turn")).toHaveCount(0);
  });

  test("refuses a phone that already holds a place, with the reason on the phone field", async ({
    page,
    browser,
    baseURL,
    viewport,
  }) => {
    const phone = guestPhone();
    await joinAsGuest(page, { name: groupName("First"), phone: phone.typed });

    const other = await freshPage(browser, baseURL, viewport);
    try {
      await other.page.goto(`/r/${SLUG}/queue`);
      await fillJoin(other.page, { name: groupName("Second"), phone: phone.typed });
      await other.page.getByRole("button", { name: "Join the queue", exact: true }).click();
      await expect(
        other.page.getByText("This phone number is already in the queue."),
      ).toBeVisible();
      await expect(other.page).toHaveURL(new RegExp(`/queue$`));
    } finally {
      await other.close();
    }
  });

  test("refuses a join when the queue is full", async ({ page }) => {
    await setSettings({ max_waiting: 1 });
    await insertEntry({ name: groupName("Full") });
    await page.goto(`/r/${SLUG}/queue`);
    await fillJoin(page, { name: groupName("Late") });
    await page.getByRole("button", { name: "Join the queue", exact: true }).click();
    await expect(page.locator("#queue-error")).toContainText(
      "The queue is full, please ask at the door",
    );
    await expect(page).toHaveURL(new RegExp(`/queue$`));
  });

  test("the party stepper stops at the largest party of the settings", async ({ page }) => {
    await setSettings({ max_party: 3 });
    await page.goto(`/r/${SLUG}/queue`);
    const more = page.getByRole("button", { name: "More guests" });
    await more.click();
    await expect(page.getByTestId("party-value")).toHaveText("3");
    await expect(more).toBeDisabled();
  });
});

test.describe("the live page", () => {
  test("leaves the queue after a confirm step, and /queue then shows the form again", async ({
    page,
  }) => {
    const name = groupName("Leave");
    await joinAsGuest(page, { name });
    const live = new URL(page.url()).pathname;

    await page.getByRole("button", { name: "Leave the queue" }).click();
    const confirm = page.getByRole("group", { name: /Leave the queue\?/ });
    await expect(confirm).toBeVisible();
    // "Stay" keeps the place
    await confirm.getByRole("button", { name: "Stay" }).click();
    await expect(confirm).toBeHidden();
    await expect(page.getByTestId(POSITION)).toHaveText("1");

    await page.getByRole("button", { name: "Leave the queue" }).click();
    await page
      .getByRole("group", { name: /Leave the queue\?/ })
      .getByRole("button", { name: "Yes, leave" })
      .click();
    await expect(page.getByRole("heading", { name: "You left the queue" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Leave the queue" })).toHaveCount(0);

    // the final state is on the link too, and the join page forgets the entry
    await page.goto(live);
    await expect(page.getByRole("heading", { name: "You left the queue" })).toBeVisible();
    await page.goto(`/r/${SLUG}/queue`);
    await expect(page.locator("#queue-name")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/queue$`));
  });

  test("the place moves up, without a reload, when the group ahead is seated", async ({
    page,
    browser,
    baseURL,
    viewport,
  }) => {
    const ahead = groupName("Ahead");
    await insertEntry({ name: ahead });
    await joinAsGuest(page, { name: groupName("Me") });
    await expect(page.getByTestId(POSITION)).toHaveText("2");
    await expect(page.getByText("1 group ahead of you")).toBeVisible();
    // a marker on the document proves that nothing reloaded the page
    await markPage(page);

    const staff = await freshPage(browser, baseURL, viewport);
    try {
      await staffLogin(staff.page, STAFF.host);
      await openStaffQueue(staff.page);
      await staff.page.getByRole("button", { name: `Seat ${ahead}` }).click();
      const dialog = staff.page.getByRole("dialog", { name: `Seat ${ahead}` });
      await radioLabel(dialog, /^Table Q3/).click();
      await dialog.getByRole("button", { name: "Seat at table" }).click();
      await expect(row(staff.page, ahead)).toHaveCount(0);
    } finally {
      await staff.close();
    }

    await eventually(page, async () => {
      await expect(page.getByTestId(POSITION)).toHaveText("1", { timeout: 1000 });
    });
    await expect(page.getByText("You are next")).toBeVisible();
    expect(await isMarked(page)).toBe(true);
  });
});

test.describe("private link", () => {
  test("an unknown link is a 404 page, never an error", async ({ page }) => {
    await page.goto(`/r/${SLUG}/queue/${"a".repeat(32)}`);
    await expect(page.getByRole("heading", { name: "This link is no longer valid" })).toBeVisible();
    await expect(page.getByText("Check the link, or ask the staff at the door.")).toBeVisible();
    // a malformed token is the same page
    await page.goto(`/r/${SLUG}/queue/not-a-token`);
    await expect(page.getByRole("heading", { name: "This link is no longer valid" })).toBeVisible();
  });

  test("the live link is never indexed, never leaked by a referrer and never cached", async ({
    request,
  }) => {
    for (const path of [
      `/r/${DOOR_SLUG}/queue/${DARIA.token}`,
      `${subdomain(DOOR_SLUG)}/queue/${DARIA.token}`,
    ]) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(200);
      expect(res.headers()["referrer-policy"]).toBe("no-referrer");
      expect(res.headers()["x-robots-tag"]).toContain("noindex");
      expect(res.headers()["cache-control"]).toContain("no-store");
    }
  });

  test("a group of Barul Vechi can be followed by its link, with its place and estimate, and no phone", async ({
    page,
  }) => {
    await page.goto(`/r/${DOOR_SLUG}/queue/${DARIA.token}`);
    await expect(page.getByTestId(POSITION)).toHaveText("1");
    await expect(page.getByTestId("live-estimate")).toHaveText(/~\d|free now|Ask the staff/);
    await expect(page.getByText("2 guests")).toBeVisible();
    await expect(page.getByRole("button", { name: "Leave the queue" })).toBeVisible();
    expect(await page.locator("body").innerText()).not.toContain("721000301");
  });
});
