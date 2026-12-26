import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./support/test";
import { ordersOn } from "./pos-support";
import { radioLabel, freshPage } from "./reservations-support";
import {
  DOOR_SLUG,
  SLUG,
  STAFF,
  TABLE,
  addWalkIn,
  cleanupQueue,
  entryByName,
  eventually,
  groupName,
  guestPhone,
  insertEntry,
  joinAsGuest,
  openStaffQueue,
  row,
  setHours,
  signIn,
  staffLogin,
  TENANT_ID,
  isMarked,
  markPage,
} from "./queue-support";

// Spec 005 AC 7 and AC 10 (staff side) on e2e-queue: its host, waiter, manager and owner work on /pos/queue. The
// queue files run one at a time (the `queue` projects), every test removes its groups, and Q1 to Q6, T1 and T2 are
// theirs alone (cleanupQueue also clears the orders that Seat opened).

test.beforeAll(async () => {
  await cleanupQueue();
  await setHours(true);
});
test.afterEach(async () => {
  await cleanupQueue();
  await setHours(true);
});

/** In the open table dialog, pick a table by its label and confirm with the dialog's submit button. */
async function pickTable(dialog: Locator, label: string, submit: string) {
  await radioLabel(dialog, new RegExp(`^Table ${label}\\b`)).click();
  await dialog.getByRole("button", { name: submit }).click();
}

const seatButton = (page: Page, name: string) =>
  row(page, name).getByRole("button", { name: `Seat ${name}` });

test.describe("the list", () => {
  for (const role of ["host", "waiter"] as const) {
    test(`a ${role} sees the groups with the phone as a call link, and no settings`, async ({
      page,
    }) => {
      const name = groupName("List");
      const phone = guestPhone();
      await insertEntry({ name, party: 4, phone: phone.stored });
      await staffLogin(page, STAFF[role]);
      await openStaffQueue(page);

      await expect(page.getByTestId("queue-summary")).toContainText("1 group · 4 people");
      const entry = row(page, name);
      await expect(entry).toHaveAttribute("data-status", "waiting");
      await expect(entry).toContainText("4 people");
      await expect(entry).toContainText("Online");
      await expect(entry).toContainText(/Waited \d+ min/);
      await expect(entry.getByTestId("entry-eta")).toHaveText(/~\d|Table free now|Ask the staff/);
      await expect(entry.getByRole("img", { name: "Position 1" })).toBeVisible();
      const tel = entry.getByRole("link", { name: `Call ${phone.stored}` });
      await expect(tel).toHaveAttribute("href", `tel:${phone.stored}`);
      await expect(tel).toContainText(phone.stored);

      // the settings are for owner and manager (the screen hides them; the database refuses anyway)
      await expect(page.getByRole("button", { name: "Queue settings" })).toHaveCount(0);
      const client = await signIn(STAFF[role]);
      const res = await client.rpc("queue_update_settings", {
        p_tenant_id: TENANT_ID,
        p_accepting: false,
        p_max_waiting: 1,
        p_max_party: 1,
        p_avg_turn_minutes: 5,
        p_call_timeout_minutes: 1,
      });
      expect(res.error?.message).toBe("forbidden");
    });
  }

  test("an empty queue says so, and the public screen link opens the entrance screen", async ({
    page,
  }) => {
    await staffLogin(page, STAFF.host);
    await openStaffQueue(page);
    await expect(page.getByTestId("queue-empty")).toContainText("The queue is empty");
    await expect(page.getByTestId("queue-summary")).toHaveText("Nobody is waiting");
    await page.getByRole("link", { name: "Public screen" }).click();
    await expect(page).toHaveURL(new RegExp(`/r/${SLUG}/queue/screen$`));
    await expect(page.getByRole("heading", { level: 1, name: "Please come in" })).toBeVisible();
  });
});

test.describe("add, call and the guest's page", () => {
  test("a host adds a walk-in, shows the tracking QR, calls them with a table, and the guest page and the entrance screen show the call", async ({
    page,
    browser,
    baseURL,
    viewport,
  }) => {
    const name = groupName("Radu");
    await staffLogin(page, STAFF.host);
    await openStaffQueue(page);

    // invalid input is refused on the form, before the server
    await page
      .getByRole("complementary", { name: "Add to the queue" })
      .getByRole("button", { name: "Add to the queue" })
      .click();
    await expect(page.getByText("Enter a name (up to 30 characters).")).toBeVisible();

    await page.getByRole("complementary").getByLabel("Name", { exact: true }).fill(name);
    await expect(page.getByTestId("walk-in-preview")).toContainText(/^Position 1, /);
    await addWalkIn(page, { name, party: 3 });

    // the tracking QR: an image and the private link
    const qr = page.getByRole("dialog", { name: "Tracking link" });
    await expect(
      qr.getByRole("img", { name: `QR code to follow ${name}'s place in the queue` }),
    ).toBeVisible();
    const link = (await qr.getByTestId("tracking-link").textContent())!.trim();
    expect(link).toMatch(/\/queue\/[0-9a-f]{32}$/);
    await qr.getByRole("button", { name: "Done" }).click();
    await expect(qr).toBeHidden();
    await expect(page.getByTestId("notice")).toContainText(`${name} was added to the queue.`);
    await expect(row(page, name)).toContainText("At the door");
    // "Show tracking QR" brings it back
    await page.getByRole("button", { name: "Show tracking QR" }).click();
    await expect(qr.getByTestId("tracking-link")).toHaveText(link);
    await qr.getByRole("button", { name: "Done" }).click();

    const guest = await freshPage(browser, baseURL, viewport);
    const screen = await freshPage(browser, baseURL, viewport);
    try {
      // the guest scans the link: place 1 of a group of 3
      await guest.page.goto(link);
      await expect(guest.page.getByTestId("position")).toHaveText("1");
      await expect(guest.page.getByText("3 guests")).toBeVisible();
      await screen.page.goto(`/r/${SLUG}/queue/screen`);
      await expect(screen.page.getByText("Nobody is called right now")).toBeVisible();

      // call with table Q4
      await row(page, name)
        .getByRole("button", { name: `Call ${name}` })
        .click();
      const dialog = page.getByRole("dialog", { name: `Call ${name}` });
      await pickTable(dialog, "Q4", "Call group");
      await expect(dialog).toBeHidden();
      await expect(row(page, name)).toHaveAttribute("data-status", "called");
      await expect(row(page, name).getByTestId("entry-eta")).toContainText(
        /^Called \d\d:\d\d · Table Q4$/,
      );

      // the guest page and the screen update without a reload
      await eventually(guest.page, async () => {
        await expect(guest.page.getByRole("heading", { name: "Your table is ready" })).toBeVisible({
          timeout: 1000,
        });
      });
      await expect(guest.page.getByTestId("called-card")).toContainText("Table Q4");
      await eventually(screen.page, async () => {
        await expect(screen.page.getByText(name)).toBeVisible({ timeout: 1000 });
      });
      await expect(screen.page.getByText("3 guests · table Q4")).toBeVisible();
      await expect(screen.page.getByText("Nobody is called right now")).toHaveCount(0);
    } finally {
      await guest.close();
      await screen.close();
    }
    expect((await entryByName(name))?.status).toBe("called");
  });

  test("a call without a table says to come to the entrance", async ({
    page,
    browser,
    baseURL,
    viewport,
  }) => {
    const name = groupName("NoTable");
    const { token } = await insertEntry({ name });
    await staffLogin(page, STAFF.waiter);
    await openStaffQueue(page);
    const guest = await freshPage(browser, baseURL, viewport);
    try {
      await guest.page.goto(`/r/${SLUG}/queue/${token}`);
      await row(page, name)
        .getByRole("button", { name: `Call ${name}` })
        .click();
      await page
        .getByRole("dialog", { name: `Call ${name}` })
        .getByRole("button", { name: "Call group" })
        .click();
      await expect(row(page, name)).toHaveAttribute("data-status", "called");
      await eventually(guest.page, async () => {
        await expect(guest.page.getByRole("heading", { name: "Your table is ready" })).toBeVisible({
          timeout: 1000,
        });
      });
      await expect(guest.page.getByTestId("called-card")).toContainText(
        "Please come to the entrance",
      );
    } finally {
      await guest.close();
    }
  });
});

test.describe("seat", () => {
  test("a waiter seats a called group: they land on the table, and the order opens with the party size", async ({
    page,
  }) => {
    const name = groupName("WSeat");
    const { token } = await insertEntry({ name, party: 3, status: "called" });
    await staffLogin(page, STAFF.waiter);
    await openStaffQueue(page);

    await seatButton(page, name).click();
    const dialog = page.getByRole("dialog", { name: `Seat ${name}` });
    // only free tables that fit 3 are offered (Q1, Q2 and T1 have 2 seats)
    await expect(radioLabel(dialog, /^Table Q5\b/)).toBeVisible();
    await expect(radioLabel(dialog, /^Table Q1\b/)).toHaveCount(0);
    await pickTable(dialog, "Q5", "Seat at table");

    await expect(page).toHaveURL(new RegExp(`/pos/tables/${TABLE.Q5}$`));
    expect((await entryByName(name))?.status).toBe("seated");
    expect((await entryByName(name))?.table_id).toBe(TABLE.Q5);
    const orders = await ordersOn(TABLE.Q5);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ status: "open", guest_count: 3 });

    // the guest's link shows the final state
    await page.goto(`/r/${SLUG}/queue/${token}`);
    await expect(
      page.getByRole("heading", { name: "You have been seated. Enjoy your meal." }),
    ).toBeVisible();
  });

  test("a host's Seat opens no order, stays on the list, and the table is not offered to the next group", async ({
    page,
  }) => {
    const first = groupName("HSeat");
    const second = groupName("HNext");
    await insertEntry({ name: first, party: 5 });
    await insertEntry({ name: second, party: 5 });
    await staffLogin(page, STAFF.host);
    await openStaffQueue(page);

    await seatButton(page, first).click();
    const dialog = page.getByRole("dialog", { name: `Seat ${first}` });
    // party 5 fits only Q6 (6 seats)
    await expect(radioLabel(dialog, /^Table Q6\b/)).toBeVisible();
    await pickTable(dialog, "Q6", "Seat at table");

    await expect(page.getByTestId("notice")).toContainText("Seated at table Q6.");
    await expect(row(page, first)).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/pos/queue$`));
    expect((await entryByName(first))?.status).toBe("seated");
    expect(await ordersOn(TABLE.Q6)).toHaveLength(0);

    // the seated table counts as occupied: the next party of 5 finds no table
    await seatButton(page, second).click();
    const next = page.getByRole("dialog", { name: `Seat ${second}` });
    await expect(next.getByText("No free table fits this group")).toBeVisible();
    await expect(next.getByRole("button", { name: "Seat at table" })).toBeDisabled();
  });
});

test.describe("no-show, remove and move", () => {
  test("no-show before the timeout asks for a confirm step, and Cancel keeps the group", async ({
    page,
  }) => {
    const name = groupName("NoShow");
    const { token } = await insertEntry({ name, status: "called", table: "Q2" });
    await staffLogin(page, STAFF.host);
    await openStaffQueue(page);
    await expect(row(page, name).getByTestId("entry-eta")).toContainText("Table Q2");

    await row(page, name)
      .getByRole("button", { name: `Mark ${name} as no-show` })
      .click();
    const dialog = page.getByRole("dialog", { name: `No-show: ${name}` });
    await expect(dialog).toContainText(
      "The group has not been called for long enough. Mark as no-show anyway?",
    );
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(row(page, name)).toHaveAttribute("data-status", "called");

    await row(page, name)
      .getByRole("button", { name: `Mark ${name} as no-show` })
      .click();
    await page
      .getByRole("dialog", { name: `No-show: ${name}` })
      .getByRole("button", { name: "Mark no-show anyway" })
      .click();
    await expect(row(page, name)).toHaveCount(0);
    expect((await entryByName(name))?.status).toBe("no_show");

    await page.goto(`/r/${SLUG}/queue/${token}`);
    await expect(
      page.getByRole("heading", { name: "Your table was given to the next group" }),
    ).toBeVisible();
  });

  test("remove needs a reason, then the group leaves the list and the guest page says so", async ({
    page,
  }) => {
    const name = groupName("Remove");
    const { token } = await insertEntry({ name });
    await staffLogin(page, STAFF.waiter);
    await openStaffQueue(page);

    await row(page, name)
      .getByRole("button", { name: `Remove ${name}` })
      .click();
    const dialog = page.getByRole("dialog", { name: `Remove ${name}` });
    await dialog.getByRole("button", { name: "Remove from queue" }).click();
    await expect(dialog.getByText("Enter a reason.")).toBeVisible();
    expect((await entryByName(name))?.status).toBe("waiting");

    await dialog.getByLabel("Reason").fill("The guest left");
    await dialog.getByRole("button", { name: "Remove from queue" }).click();
    await expect(row(page, name)).toHaveCount(0);
    expect((await entryByName(name))?.status).toBe("removed");

    await page.goto(`/r/${SLUG}/queue/${token}`);
    await expect(
      page.getByRole("heading", { name: "You were removed from the queue" }),
    ).toBeVisible();
  });

  test("move up and move down swap the place of a group with its neighbour", async ({ page }) => {
    const a = groupName("MoveA");
    const b = groupName("MoveB");
    await insertEntry({ name: a });
    await insertEntry({ name: b });
    await staffLogin(page, STAFF.host);
    await openStaffQueue(page);
    const rows = page.getByTestId("queue-entry");
    await expect(rows.first()).toContainText(a);
    // the first group cannot go up, the last cannot go down
    await expect(page.getByRole("button", { name: `Move ${a} up` })).toBeDisabled();
    await expect(page.getByRole("button", { name: `Move ${b} down` })).toBeDisabled();

    await page.getByRole("button", { name: `Move ${b} up` }).click();
    await expect(rows.first()).toContainText(b);
    await expect(row(page, b).getByRole("img", { name: "Position 1" })).toBeVisible();
    await expect(row(page, a).getByRole("img", { name: "Position 2" })).toBeVisible();

    await page.getByRole("button", { name: `Move ${b} down` }).click();
    await expect(rows.first()).toContainText(a);
    await expect(row(page, a).getByRole("img", { name: "Position 1" })).toBeVisible();
  });
});

test.describe("live updates and settings", () => {
  test("a guest who joins, and a walk-in added on another device, appear on an open list without a reload", async ({
    page,
    browser,
    baseURL,
    viewport,
  }) => {
    await staffLogin(page, STAFF.waiter);
    await openStaffQueue(page);
    await expect(page.getByTestId("queue-empty")).toBeVisible();
    await markPage(page);

    const online = groupName("Online");
    const guest = await freshPage(browser, baseURL, viewport);
    const host = await freshPage(browser, baseURL, viewport);
    try {
      await joinAsGuest(guest.page, { name: online });
      await expect(row(page, online)).toContainText("Online");
      await expect(page.getByTestId("queue-summary")).toContainText("1 group");

      const door = groupName("Door");
      await staffLogin(host.page, STAFF.host);
      await openStaffQueue(host.page);
      await addWalkIn(host.page, { name: door });
      await expect(host.page.getByRole("dialog", { name: "Tracking link" })).toBeVisible();
      await expect(row(page, door)).toContainText("At the door");
      await expect(page.getByTestId("queue-summary")).toContainText("2 groups");

      // and a removal on the other device leaves this list too
      await host.page.getByRole("button", { name: "Done" }).click();
      await row(host.page, online)
        .getByRole("button", { name: `Remove ${online}` })
        .click();
      await host.page.getByLabel("Reason").fill("Duplicate");
      await host.page.getByRole("button", { name: "Remove from queue" }).click();
      await expect(row(page, online)).toHaveCount(0);
    } finally {
      await guest.close();
      await host.close();
    }
    expect(await isMarked(page)).toBe(true);
  });

  for (const role of ["manager", "owner"] as const) {
    test(`the ${role} edits the queue settings: a refused value, then not accepting hides the join form`, async ({
      page,
    }) => {
      await staffLogin(page, STAFF[role]);
      await openStaffQueue(page);
      await page.getByRole("button", { name: "Queue settings" }).click();
      const dialog = page.getByRole("dialog", { name: "Queue settings" });
      await expect(dialog.getByLabel("Most groups waiting")).toHaveValue("30");
      await expect(dialog.getByLabel("Largest party")).toHaveValue("8");

      await dialog.getByLabel("Largest party").fill("0");
      await dialog.getByRole("button", { name: "Save settings" }).click();
      await expect(dialog.getByText("Enter a whole number from 1 to 50.")).toBeVisible();

      await dialog.getByLabel("Largest party").fill("6");
      await dialog.getByLabel("Accepting guests").uncheck();
      await dialog.getByRole("button", { name: "Save settings" }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByTestId("notice")).toContainText("Settings saved");

      await page.goto(`/r/${SLUG}/queue`);
      await expect(
        page
          .getByRole("status")
          .getByText("The queue is not accepting guests right now", { exact: true }),
      ).toBeVisible();
    });
  }
});

test.describe("who may open the queue", () => {
  test("a signed-out visitor is sent to the login", async ({ page }) => {
    await page.goto(`/r/${SLUG}/pos/queue`);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText("Seat")).toHaveCount(0);
  });

  test("another restaurant's staff get a 403 on this queue and see none of its groups", async ({
    page,
  }) => {
    await insertEntry({ name: groupName("Private"), phone: guestPhone().stored });
    await staffLogin(page, "waiter@barul-vechi.demo", DOOR_SLUG);
    const res = await page.goto(`/r/${SLUG}/pos/queue`);
    expect(res?.status()).toBe(403);
    await expect(page.getByTestId("queue-entry")).toHaveCount(0);
    await expect(page.getByText("E2E-Private")).toHaveCount(0);
  });
});
