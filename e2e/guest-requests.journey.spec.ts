import { devices, expect, type Browser, type Locator, type Page } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { test } from "./support/test";
import { Cleanup, serviceDb } from "./support/invites";
import { expectStatus } from "./helpers";
import { ALL } from "./support/manage-tables";
import {
  guestUrl,
  liveRequests,
  pollNow,
  seatTable,
  tableCode,
  waiterTakes,
} from "./support/guest-requests";
import {
  canJoinTopic,
  clientFor,
  createStaffTenant,
  loginPos,
  refusal,
  type StaffTenant,
} from "./support/staff";

// Spec 008 part 008d: the journeys that cross the guest's phone, the waiter's screens and the manager, which no single
// part could test. Every test owns a restaurant (`run-<id>`, Full plan, table R1), so desktop and tablet run in parallel.
// The guest is the real page in a phone-sized context; staff are real browser sessions, so the waiter's screen is
// asserted to update with no reload (spec 008 AC 24, 25).
test.describe.configure({ timeout: 90_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const MEMBERS = [...ALL, { key: "waiter2", role: "waiter" as const, name: "Walt Waiter" }];
const LIVE = { timeout: 5000 };

const call = (page: Page) => page.getByRole("region", { name: "Call the waiter" });
const bill = (page: Page) => page.getByRole("region", { name: "Ask for the bill" });
const callButton = (page: Page) =>
  call(page).getByRole("button", { name: "Call the waiter", exact: true });
const row = (page: Page, title: string) =>
  page.getByTestId("request-row").filter({ hasText: title });
const inboxUrl = (t: Pick<StaffTenant, "slug">) => `/r/${t.slug}/pos/requests`;

async function setup() {
  const t = await createStaffTenant(cleanup, "full", MEMBERS);
  const { token, manager } = await tableCode(t);
  return { t, token, manager };
}

/** A guest's phone: a Pixel 7 context (viewport, touch, mobile user agent). `test` gives it its own x-real-ip. */
async function guestPhone(browser: Browser, t: StaffTenant, token: string): Promise<Page> {
  const phone: Partial<(typeof devices)[string]> = { ...devices["Pixel 7"] };
  delete phone.defaultBrowserType; // not a context option
  const context = await browser.newContext(phone);
  const page = await context.newPage();
  await page.goto(guestUrl(t, token));
  await expect(page.getByTestId("table-label")).toHaveText("Table R1");
  return page;
}

/**
 * Poll the guest page (what its 10 second timer does) until `target` shows. One poll can land before the waiter's action
 * commits, or a slow earlier one can answer after it, so the poll is repeated instead of trusted once.
 */
async function polledVisible(page: Page, target: Locator): Promise<void> {
  await expect(async () => {
    await pollNow(page);
    await expect(target).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
}

/** A staff member signed in on a page of their own, on `path`, with the Realtime channels live. */
async function staffPage(browser: Browser, t: StaffTenant, key: string, path: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginPos(page, t, key);
  await page.goto(path);
  await expect(page.getByRole("status").getByText("Live")).toBeVisible();
  return page;
}

async function closeOrder(t: StaffTenant, orderId: string, waiter: SupabaseClient) {
  const cur = await waiter.from("orders").select("version").eq("id", orderId).single();
  const closed = await waiter.rpc("pos_close_order", {
    p_tenant_id: t.id,
    p_order_id: orderId,
    p_expected_version: (cur.data as { version: number }).version,
  });
  expect(closed.error).toBeNull();
}

test.describe("call the waiter: guest, inbox, take, hand-off, done", () => {
  test("the waiter sees the call live and takes it; a hand-off keeps the guest on 'A waiter is coming'", async ({
    browser,
  }) => {
    const { t, token } = await setup();
    const guest = await guestPhone(browser, t, token);
    const waiter = await staffPage(browser, t, "waiter", inboxUrl(t));
    const colleague = await staffPage(browser, t, "waiter2", inboxUrl(t));
    await expect(waiter.getByText("Nothing to resolve")).toBeVisible();
    const map = await staffPage(browser, t, "waiter", `/r/${t.slug}/pos`);
    await expect(map.getByTestId("calling-marker")).toHaveCount(0);

    await callButton(guest).click();
    await expect(call(guest).getByText("Sent. A waiter will come.")).toBeVisible();

    // Both waiters' inboxes get the row and the badge with no reload.
    for (const p of [waiter, colleague]) {
      await expect(row(p, "Table R1 is calling")).toBeVisible(LIVE);
      await expect(p.getByTestId("requests-badge")).toContainText("1", LIVE);
    }

    // The table map marks the table with the word "Calling" as soon as the call exists (AC 26) ...
    await expect(map.getByTestId("calling-marker").getByText("Calling")).toBeVisible(LIVE);

    const mine = row(waiter, "Table R1 is calling");
    await mine.getByRole("button", { name: /I'll take it/ }).click();
    // ... and drops it once someone has taken the request.
    await expect(map.getByTestId("calling-marker")).toHaveCount(0, LIVE);
    await expect(mine.getByText("Taken by you")).toBeVisible();
    await expect(
      row(colleague, "Table R1 is calling").getByText("Taken by Wanda Waiter"),
    ).toBeVisible(LIVE);

    await polledVisible(guest, call(guest).getByText("A waiter is coming."));
    await expect(call(guest).getByRole("button", { name: /^Cancel/ })).toHaveCount(0);
    await expect(guest.getByText("Wanda")).toHaveCount(0); // no staff name for the guest (AC 7)

    // Hand-off: still taken, now by the colleague; the guest sees no change.
    await mine.getByRole("button", { name: /Hand to a colleague/ }).click();
    await waiter
      .getByRole("dialog")
      .getByRole("button", { name: /Walt Waiter/ })
      .click();
    const theirs = row(colleague, "Table R1 is calling");
    await expect(theirs.getByText("Taken by you")).toBeVisible(LIVE);
    await expect(mine.getByText("Taken by Walt Waiter")).toBeVisible();
    await polledVisible(guest, call(guest).getByText("A waiter is coming."));
    expect((await liveRequests(t, token)).filter((r) => r.kind === "call")).toMatchObject([
      { status: "taken" },
    ]);

    // The colleague finishes it: gone from both inboxes, and the guest is back to the first state with "Done at".
    await theirs.getByRole("button", { name: /^Done/ }).click();
    await expect(theirs).toHaveCount(0);
    await expect(row(waiter, "Table R1 is calling")).toHaveCount(0, LIVE);
    await expect(waiter.getByTestId("requests-badge")).toHaveCount(0, LIVE);
    await polledVisible(guest, callButton(guest));
    await expect(call(guest)).toContainText(/Done at \d{2}:\d{2}/);
  });
});

test.describe("ask for the bill: the map flag and the end of the order", () => {
  test("the waiter's map shows Bill; closing the order clears the inbox and the guest sees it done", async ({
    browser,
  }) => {
    const { t, token } = await setup();
    const { orderId, waiter: waiterDb } = await seatTable(t);
    const map = await staffPage(browser, t, "waiter", `/r/${t.slug}/pos`);
    const inbox = await staffPage(browser, t, "waiter2", inboxUrl(t));
    const r1 = map.getByRole("button", { name: /^R1\b/ });
    await expect(r1).toHaveAttribute("data-state", "seated", LIVE);

    const guest = await guestPhone(browser, t, token);
    await bill(guest).getByRole("radio", { name: "Cash" }).check({ force: true });
    await bill(guest).getByRole("button", { name: "Ask for the bill", exact: true }).click();
    await expect(bill(guest).getByText("Sent. Paying by cash.")).toBeVisible();

    // The map flips to Bill with no reload, and the inbox lists the request with how the table pays.
    await expect(r1).toHaveAttribute("data-state", "bill", LIVE);
    await expect(r1).toContainText("Bill");
    const entry = row(inbox, "Table R1 asks for the bill");
    await expect(entry).toBeVisible(LIVE);
    await expect(entry).toContainText("cash, one bill");

    // A waiter claims it (the definer behind "Open the bill"); the other inbox shows who has it, live.
    await waiterTakes(t, token, "bill");
    await expect(entry.getByText("Taken by Wanda Waiter")).toBeVisible(LIVE);
    await polledVisible(guest, bill(guest).getByText("A waiter is coming with the bill."));

    // Closing the order ends the request as done (AC 13a), for the staff screens and for the guest.
    await closeOrder(t, orderId, waiterDb);
    await expect(entry).toHaveCount(0, LIVE);
    await expect(inbox.getByTestId("requests-badge")).toHaveCount(0, LIVE);
    await polledVisible(
      guest,
      bill(guest).getByRole("button", { name: "Ask for the bill", exact: true }),
    );
    await expect(bill(guest)).toContainText(/Done at \d{2}:\d{2}/);
    expect((await liveRequests(t, token)).filter((r) => r.kind === "bill")).toMatchObject([
      { status: "done" },
    ]);
  });
});

test.describe("the manager replaces a table code", () => {
  test("the old code stops working, the new one works, and a request made through the old one stays in the inbox", async ({
    browser,
  }) => {
    const { t, token, manager } = await setup();
    const waiter = await staffPage(browser, t, "waiter", inboxUrl(t));
    const guest = await guestPhone(browser, t, token);
    await callButton(guest).click();
    await expect(row(waiter, "Table R1 is calling")).toBeVisible(LIVE);

    const replaced = await manager.rpc("manage_replace_table_code", {
      p_tenant_id: t.id,
      p_table_id: t.tableId,
    });
    expect(replaced.error).toBeNull();
    const fresh = (await tableCode(t)).token;
    expect(fresh).not.toBe(token);

    // The phone that scanned the old code is told at once on its next poll.
    await polledVisible(
      guest,
      guest.getByRole("heading", { level: 1, name: "This code no longer works" }),
    );
    await guest.goto(guestUrl(t, token));
    await expect(
      guest.getByRole("heading", { level: 1, name: "This code no longer works" }),
    ).toBeVisible();
    // The request stays, and the waiter can still take it.
    await expect(row(waiter, "Table R1 is calling")).toBeVisible();
    await row(waiter, "Table R1 is calling")
      .getByRole("button", { name: /I'll take it/ })
      .click();
    await expect(row(waiter, "Table R1 is calling").getByText("Taken by you")).toBeVisible();

    // The new code opens the table, and shows the request still open (taken by the waiter).
    await guest.goto(guestUrl(t, fresh));
    await expect(guest.getByTestId("table-label")).toHaveText("Table R1");
    await expect(call(guest).getByText("A waiter is coming.")).toBeVisible();
  });
});

test.describe("the plan gate across both sides", () => {
  test("after a downgrade the guest page says 'Ask a member of staff'; the inbox, nav item and an open request's actions are gone", async ({
    browser,
  }) => {
    const { t, token } = await setup();
    const guest = await guestPhone(browser, t, token);
    const waiter = await staffPage(browser, t, "waiter", `/r/${t.slug}/pos`);
    await expect(waiter.getByRole("link", { name: /To resolve/ })).toBeVisible();
    await callButton(guest).click();
    await expect(call(guest).getByText("Sent. A waiter will come.")).toBeVisible();
    const [open] = await liveRequests(t, token);
    expect(open).toMatchObject({ kind: "call", status: "open" });

    const down = await serviceDb().from("tenants").update({ plan_code: "service" }).eq("id", t.id);
    expect(down.error).toBeNull();

    // AC 29: the request stays in the table, but is not shown and cannot change.
    await guest.reload();
    await expect(guest.getByTestId("table-label")).toHaveText("Table R1");
    await expect(guest.getByTestId("ask-staff")).toContainText("Ask a member of staff");
    await expect(guest.getByRole("button", { name: "Call the waiter", exact: true })).toHaveCount(
      0,
    );
    await expect(guest.getByText("Sent. A waiter will come.")).toHaveCount(0);
    await expect(guest.getByRole("button", { name: /^Cancel/ })).toHaveCount(0);
    const taken = await refusal(await clientFor(t.user.waiter!), "requests_take", {
      p_tenant_id: t.id,
      p_request_id: open!.id,
    });
    expect(taken).toMatchObject({ code: "PL001", message: "feature_not_in_plan" });

    await waiter.reload();
    await expect(waiter.getByRole("link", { name: "POS", exact: true })).toBeVisible();
    await expect(waiter.getByRole("link", { name: /To resolve/ })).toHaveCount(0);
    await expectStatus(waiter, inboxUrl(t), 403);
  });
});

test.describe("tenant isolation of the journey", () => {
  test("another restaurant's waiter never receives this table's request, live or by URL", async ({
    browser,
  }) => {
    const a = await setup();
    const b = await setup();
    // Both inboxes are live before the guest calls, so a leak could only show as a live row.
    const mine = await staffPage(browser, a.t, "waiter", inboxUrl(a.t));
    const other = await staffPage(browser, b.t, "waiter", inboxUrl(b.t));
    const guest = await guestPhone(browser, a.t, a.token);
    await callButton(guest).click();
    await expect(call(guest).getByText("Sent. A waiter will come.")).toBeVisible();

    await expect(row(mine, "Table R1 is calling")).toBeVisible(LIVE);
    await expect(other.getByText("Nothing to resolve")).toBeVisible();
    await expect(other.getByTestId("requests-badge")).toHaveCount(0);
    await expect(row(other, "Table R1")).toHaveCount(0);
    await expectStatus(other, inboxUrl(a.t), 403);

    // The private topic is closed to the other restaurant's staff, and open to this one's.
    expect(await canJoinTopic(await clientFor(b.t.user.waiter!), `tenant:${a.t.id}:requests`)).toBe(
      false,
    );
    expect(await canJoinTopic(await clientFor(a.t.user.waiter!), `tenant:${a.t.id}:requests`)).toBe(
      true,
    );
  });
});
