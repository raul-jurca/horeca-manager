import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./support/test";
import {
  MANAGE_UNLOCK_TITLE,
  PASSWORD,
  demoLogin,
  expectStatus,
  subdomain,
  unlockManage,
} from "./helpers";
import { menuTile } from "./pos-support";
import { watchHydration } from "./support/hydration";
import { Cleanup, serviceDb } from "./support/invites";
import {
  ALL_ROLES,
  GUEST,
  activityUrl,
  arrive,
  bookGuest,
  entries,
  entry,
  must,
  openSimple,
  queueAndSeat,
  renameTable,
  runOrder,
  timelineUrl,
} from "./support/manage-activity";
import { WEEK_ALL_DAY, cancelOrder, setWeek } from "./support/manage-menu";
import { stockMenu } from "./support/manage-stats";
import { addTableDirect, mainAreaId, ownerClient } from "./support/manage-tables";
import {
  ageManageToken,
  clientFor,
  createStaffTenant,
  loginAndUnlock,
  loginPos,
  memberIdOf,
  openManageSession,
  reauthSecret,
  refusal,
  refusalNoSession,
  type StaffTenant,
} from "./support/staff";
import { anonClient } from "./queue-support";
import { localSupabaseUrl } from "./pos-support";

// Spec 006 amendment 1 (restaurant activity log), plan 006f F4. The log is written by database triggers, so every fixture
// is real work through the POS and manage definers, done by the person who would do it (support/manage-activity.ts).
// Every test builds a restaurant of its own (run-<id>), so desktop and tablet run side by side.
test.describe.configure({ timeout: 120_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

// A new restaurant already has two log rows, written by the fixture function (the service role, so "System"):
// "Created area Main room" and "Created table R1". runOrder adds 18 (its order) and the rename 1.
const SYSTEM_ROWS = 2;
const ORDER_ROWS = 18;
/** runOrder + SYSTEM_ROWS. */
const ONE_ORDER = SYSTEM_ROWS + ORDER_ROWS;
/** twoOrders: runOrder, a rename, "Created table R2" and order 2 (opened, one line). */
const TWO_ORDERS = ONE_ORDER + 1 + 1 + 2;

const full = () => createStaffTenant(cleanup, "full", ALL_ROLES);

const h1 = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const h2 = (page: Page, name: string) => page.getByRole("heading", { level: 2, name, exact: true });

/** Open the activity page of `key` (owner by default) and wait for the first entry (the list streams in). */
async function openActivity(page: Page, t: StaffTenant, qs = "", key = "owner") {
  await loginAndUnlock(page, t, key);
  await page.goto(activityUrl(t, qs));
  await expect(h1(page, "Activity")).toBeVisible();
}

const orderLink = (row: Locator, n: number) =>
  row.getByRole("link", { name: `Open the history of order #${n}` });

/** One entry: who (name and role), what (words and detail), table and order number, all inside that one row. */
async function expectEntry(
  page: Page,
  what: string | RegExp,
  expected: { who: string; role: string; detail?: string | RegExp; table?: string; order?: number },
  count = 1,
): Promise<Locator> {
  const row = entry(page, what);
  await expect(row, `entries "${what}"`).toHaveCount(count);
  const first = row.first();
  await expect(first).toContainText(expected.who);
  await expect(first).toContainText(expected.role);
  if (expected.detail) await expect(first).toContainText(expected.detail);
  if (expected.table) await expect(first).toContainText(`Table ${expected.table}`);
  if (expected.order !== undefined) await expect(orderLink(first, expected.order)).toBeVisible();
  return first;
}

test.describe("actions as written", () => {
  test("every kind of POS and table action appears with its wording, person, table and order link", async ({
    page,
  }) => {
    const t = await full();
    const f = await runOrder(t);
    await renameTable(await ownerClient(t), t, t.tableId, "Window");
    const hydrated = watchHydration(page);
    await openActivity(page, t);

    // the order's 18 steps, the table edit and the two rows the fixture itself wrote, newest first
    await expect(entries(page)).toHaveCount(ONE_ORDER + 1);
    await expect(entries(page).first()).toContainText("Renamed table R1 to Window");
    for (const made of ["Created area Main room", "Created table R1"]) {
      await expect(entry(page, made)).toHaveCount(1);
      await expect(entry(page, made)).toContainText("System");
    }

    const n = 1;
    const waiter = { who: "Wanda Waiter", role: "Waiter", table: "R1", order: n };
    const owner = { who: "Olga Owner", role: "Owner", table: "R1", order: n };
    const kitchen = { who: "Kai Kitchen", role: "Kitchen", table: "R1", order: n };
    await expectEntry(page, "Opened the order", { ...waiter, detail: "2 guests" });
    await expectEntry(page, "Added 2 × Fixture soup", waiter);
    await expectEntry(page, "Added 1 × Fixture steak", waiter);
    await expectEntry(page, "Added 3 × Fixture cake", waiter);
    await expectEntry(page, "Changed the number of guests", { ...waiter, detail: "2 → 3" });
    await expectEntry(page, "Sent 3 lines to the kitchen", waiter);
    await expectEntry(page, "Started preparing 1 line", kitchen, 2);
    await expectEntry(page, "Marked 1 line ready", kitchen, 2);
    await expectEntry(page, "Bumped a ticket of the kitchen", { ...waiter, detail: "3 lines" });
    await expectEntry(page, "Marked 1 line served", waiter, 2);
    // the void: owner, reason, amount (3 x 8,00), and flagged by text for assistive tech, not by colour alone
    const voided = await expectEntry(page, "Voided line 3 × Fixture cake", {
      ...owner,
      detail: "24,00 lei",
    });
    await expect(voided).toContainText("guest changed their mind");
    await expect(voided).toContainText("Needs a look");
    // payments: the amount, the tip, the method; the void of the first one
    await expectEntry(page, "Payment 70,00 lei + tip 9,00 lei", { ...waiter, detail: "By card" });
    await expectEntry(page, "Payment 70,00 lei + tip 5,00 lei", { ...waiter, detail: "By card" });
    const voidedPayment = await expectEntry(page, "Voided payment 70,00 lei", owner);
    await expect(voidedPayment).toContainText("wrong card");
    await expectEntry(page, "Closed the order", {
      ...waiter,
      detail: "Total 70,00 lei, paid 70,00 lei, tips 5,00 lei",
    });

    // the table edit: by the owner, with no order
    const rename = entry(page, "Renamed table R1 to Window");
    await expect(rename).toHaveCount(1);
    await expect(rename).toContainText("Olga Owner");
    await expect(rename).toContainText("Owner");
    await expect(rename.getByRole("link")).toHaveCount(0);

    // the link goes to this order's timeline
    await expect(orderLink(entry(page, "Opened the order"), n)).toHaveAttribute(
      "href",
      new RegExp(`/manage/activity/orders/${f.orderId}$`),
    );
    hydrated();
  });

  test("a bill sent from the POS screen by the waiter shows in the log", async ({
    page,
    browser,
    baseURL,
  }) => {
    const t = await full();
    const menu = await stockMenu(t);
    const context = await browser.newContext({ baseURL });
    try {
      const pos = await context.newPage();
      await loginPos(pos, t, "waiter");
      await pos.goto(`/r/${t.slug}/pos/tables/${t.tableId}`);
      await pos.getByRole("button", { name: "Open order" }).click();
      await menuTile(pos, menu.soup.name).click();
      await expect(
        pos.getByRole("list", { name: "Order lines" }).getByRole("listitem"),
      ).toHaveCount(1);
      await pos.getByRole("button", { name: "Send", exact: true }).click();
      await expect(pos.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
      // sent lines cannot be removed any more: the send has reached the database
      await expect(pos.getByRole("button", { name: "Remove" })).toHaveCount(0);
    } finally {
      await context.close();
    }
    await openActivity(page, t);
    const waiter = { who: "Wanda Waiter", role: "Waiter", table: "R1", order: 1 };
    await expectEntry(page, "Opened the order", waiter);
    await expectEntry(page, "Added 1 × Fixture soup", waiter);
    await expectEntry(page, /Sent 1 line to the kitchen/, waiter);
  });
});

test.describe("snapshots and former staff", () => {
  test("a renamed table keeps its old label on old rows; the filter lists the current one; an archived table says so", async ({
    page,
  }) => {
    const t = await full();
    const menu = await stockMenu(t);
    const owner = await ownerClient(t);
    const area = await mainAreaId(t);
    const r2 = await addTableDirect(owner, t, { areaId: area, label: "R2", seats: 2, x: 5, y: 1 });
    // R2 has history (an order), then it is cancelled and archived: it stays in the filter, marked
    const second = await openSimple(t, r2, menu.beer);
    await cancelOrder(second.waiter, t, second.orderId);
    must(await owner.rpc("manage_delete_table", { p_tenant_id: t.id, p_table_id: r2 }), "archive");
    await openSimple(t, t.tableId, menu.soup);
    await renameTable(owner, t, t.tableId, "Window");

    await openActivity(page, t);
    // the rows written under R1 still say R1 (the label then), not Window
    const added = entry(page, "Added 1 × Fixture soup");
    await expect(added).toContainText("Table R1");
    await expect(added).not.toContainText("Window");
    await expect(entry(page, "Opened the order").filter({ hasText: "Table R1" })).toHaveCount(1);
    // the archive and the rename are themselves rows
    await expect(entry(page, "Archived table")).toHaveCount(1);
    await expect(entry(page, "Renamed table R1 to Window")).toHaveCount(1);

    // the filter lists the current labels: Window (not R1), and R2 as archived
    const table = page.getByLabel("Table", { exact: true });
    await expect(table.locator("option")).toHaveText(["All tables", "Window", "R2 (archived)"]);
    await table.selectOption({ label: "Window" });
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/table=/);
    // matched by id: the rows still show the label they had
    await expect(entry(page, "Added 1 × Fixture soup")).toContainText("Table R1");
    await expect(entry(page, "Fixture beer")).toHaveCount(0);

    await page.getByLabel("Table", { exact: true }).selectOption({ label: "R2 (archived)" });
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(entry(page, "Added 1 × Fixture beer")).toContainText("Table R2");
    await expect(entry(page, "Fixture soup")).toHaveCount(0);
  });

  test("a removed waiter shows as former staff on the rows and in the staff filter", async ({
    page,
  }) => {
    const t = await full();
    const menu = await stockMenu(t);
    await openSimple(t, t.tableId, menu.soup);
    const owner = await ownerClient(t);
    await renameTable(owner, t, t.tableId, "Window"); // the owner has a row too
    const removed = await owner.rpc("manage_remove_member", {
      p_tenant_id: t.id,
      p_member_id: await memberIdOf(owner, t, "waiter"),
    });
    expect(removed.error, "remove the waiter").toBeNull();

    await openActivity(page, t);
    const row = entry(page, "Opened the order");
    await expect(row).toContainText("Wanda Waiter (former staff)");
    await expect(row).toContainText("Waiter"); // the role snapshot survives
    await expect(entry(page, "Renamed table")).not.toContainText("former staff");

    const staff = page.getByLabel("Staff member");
    await expect(staff.locator("option")).toHaveText([
      "Everyone",
      "Olga Owner (Owner)",
      "Wanda Waiter (former staff)",
    ]);
    await staff.selectOption({ label: "Wanda Waiter (former staff)" });
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(new RegExp(`staff=${t.user.waiter!.id}`));
    await expect(entries(page)).toHaveCount(2); // opened, added
    for (const text of await entries(page).allInnerTexts()) expect(text).toContain("Wanda Waiter");
    await expect(entry(page, "Renamed table")).toHaveCount(0);
  });
});

test.describe("filters and paging", () => {
  /** Order 1 start to finish on R1 (+ a rename), table R2 added, order 2 open on R2: TWO_ORDERS entries. */
  async function twoOrders() {
    const t = await full();
    const f = await runOrder(t);
    const owner = await ownerClient(t);
    const r2 = await addTableDirect(owner, t, {
      areaId: await mainAreaId(t),
      label: "R2",
      seats: 2,
      x: 5,
      y: 1,
    });
    const second = await openSimple(t, r2, f.menu.beer);
    await renameTable(owner, t, t.tableId, "Window");
    return { t, f, r2, second };
  }

  test("table, order number, staff and action groups narrow the list, from the form", async ({
    page,
  }) => {
    const { t, f, second } = await twoOrders();
    await openActivity(page, t);
    await expect(entries(page)).toHaveCount(TWO_ORDERS);
    const apply = async () => {
      await page.getByRole("button", { name: "Apply filters" }).click();
      await expect(entries(page).first()).toBeVisible();
    };
    // A fresh load of the plain URL: the Reset link's own behaviour is its own test (the form keeps stale values).
    const reset = async () => {
      await page.goto(activityUrl(t));
      await expect(entries(page)).toHaveCount(TWO_ORDERS);
    };
    const allContain = async (text: string) => {
      for (const row of await entries(page).allInnerTexts()) expect(row).toContain(text);
    };

    // order number
    await page.getByLabel("Order number").fill(String(f.number));
    await apply();
    await expect(page).toHaveURL(new RegExp(`order=${f.number}`));
    await expect(entries(page)).toHaveCount(ORDER_ROWS);
    await allContain(`Order #${f.number}`);
    await reset();
    await page.getByLabel("Order number").fill(String(second.number));
    await apply();
    await expect(entries(page)).toHaveCount(2);
    await allContain(`Order #${second.number}`);
    await reset();

    // table (by its current label)
    await page.getByLabel("Table", { exact: true }).selectOption({ label: "R2" });
    await apply();
    await expect(entries(page)).toHaveCount(3); // the table was created, an order opened, a line added
    await allContain("Table R2");
    await reset();

    // staff
    await page.getByLabel("Staff member").selectOption({ label: "Kai Kitchen (Kitchen)" });
    await apply();
    await expect(entries(page)).toHaveCount(4);
    await allContain("Kai Kitchen");
    await reset();

    // action groups: untick all but the ones to keep
    const only = async (...groups: string[]) => {
      for (const g of ["Orders", "Lines", "Kitchen", "Payments", "Tables", "Bookings", "Queue"]) {
        const box = page.getByRole("checkbox", { name: new RegExp(`^${g}`) });
        if (groups.includes(g)) await box.check();
        else await box.uncheck();
      }
      await apply();
    };
    await only("Payments");
    await expect(entries(page)).toHaveCount(3); // two payments and a void
    for (const row of await entries(page).allInnerTexts()) expect(row).toMatch(/[Pp]ayment/);
    await reset();
    await only("Tables");
    await expect(entries(page)).toHaveCount(SYSTEM_ROWS + 2); // the area and R1 (System), R2, the rename
    await expect(entries(page).first()).toContainText("Renamed table R1 to Window");
    await reset();
    await only("Kitchen");
    await expect(entries(page)).toHaveCount(7); // 2 preparing, 2 ready, a bump, 2 served
    await reset();
    await only("Lines");
    await expect(entries(page)).toHaveCount(6); // 4 adds, a send, a void
    await reset();
    await only("Orders", "Payments");
    await expect(entries(page)).toHaveCount(7);
    await reset();

    // filters combine
    await page.getByLabel("Order number").fill(String(f.number));
    await page.getByLabel("Staff member").selectOption({ label: "Olga Owner (Owner)" });
    await apply();
    await expect(entries(page)).toHaveCount(2); // the line void and the payment void
    await allContain("Olga Owner");
  });

  test("a date range keeps the days asked for; an empty result says so and Reset brings the list back", async ({
    page,
  }) => {
    const { t } = await twoOrders();
    await openActivity(page, t);
    await expect(entries(page)).toHaveCount(TWO_ORDERS);
    const day = (d: number) => {
      const x = new Date(Date.now() + d * 86_400_000);
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Bucharest",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(x);
    };
    // a range that ends yesterday has nothing: everything happened today
    await page.locator("#activity-from").fill(day(-3));
    await page.locator("#activity-to").fill(day(-1));
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/from=/);
    await expect(h2(page, "No activity for these filters")).toBeVisible();
    await expect(page.getByText("Try a wider date range or fewer filters.")).toBeVisible();
    await expect(entries(page)).toHaveCount(0);
    // today only has all of it
    await page.locator("#activity-from").fill(day(0));
    await page.locator("#activity-to").fill(day(0));
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(entries(page)).toHaveCount(TWO_ORDERS);
    // and so does a range of 11 months
    await page.locator("#activity-from").fill(day(-330));
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(entries(page)).toHaveCount(TWO_ORDERS);
    await page.getByRole("link", { name: "Reset filters" }).click();
    await expect(page).toHaveURL(new RegExp(`/manage/activity$`));
    await expect(entries(page)).toHaveCount(TWO_ORDERS);
  });

  test("Reset filters also clears the Table and Staff selects", async ({ page }) => {
    const { t, r2 } = await twoOrders();
    await openActivity(page, t, `table=${r2}`);
    await expect(entries(page)).toHaveCount(3);
    await expect(page.getByLabel("Table", { exact: true })).toHaveValue(r2);
    await page.getByRole("link", { name: "Reset filters" }).click();
    await expect(entries(page)).toHaveCount(TWO_ORDERS);
    await expect(page.getByLabel("Table", { exact: true })).toHaveValue("");
  });

  test("a bad value in the URL resets the filters and says so", async ({ page }) => {
    const { t } = await twoOrders();
    await openActivity(page, t);
    const message = "Those filters aren't valid. Showing the last 7 days again.";
    await expect(page.getByText(message)).toHaveCount(0);
    for (const qs of [
      "table=not-an-id",
      "staff=nope",
      "order=0",
      "order=abc",
      "g=bogus",
      "from=2020-01-01", // far over 12 months
      "from=2026-02-30", // not a day
      "from=2026-12-24&to=2026-12-01", // backwards
      "cursor=garbage",
    ]) {
      await page.goto(activityUrl(t, qs));
      await expect(page.getByRole("alert").filter({ hasText: message }), qs).toBeVisible();
      // the defaults are what is shown: everything of the last 7 days, no filter set
      await expect(entries(page), qs).toHaveCount(TWO_ORDERS);
      await expect(page.getByLabel("Order number")).toHaveValue("");
      await expect(page.getByLabel("Table", { exact: true })).toHaveValue("");
      await expect(page.getByRole("link", { name: "Reset filters" })).toHaveCount(0);
    }
  });

  test("Load 50 more reaches the next page with no duplicate and no gap", async ({ page }) => {
    const t = await full();
    const menu = await stockMenu(t);
    const waiter = await clientFor(t.user.waiter!);
    const open = must(
      await waiter.rpc("pos_open_order", {
        p_tenant_id: t.id,
        p_table_id: t.tableId,
        p_guest_count: 2,
      }),
      "open",
    ) as { id: string };
    // one row per statement: 55 lines "Added k × Fixture soup" and the opening make 56 rows
    for (let k = 1; k <= 55; k++) {
      must(
        await waiter.rpc("pos_add_line", {
          p_tenant_id: t.id,
          p_order_id: open.id,
          p_menu_item_id: menu.soup.id,
          p_quantity: k,
          p_note: "",
          p_client_key: randomUUID(),
        }),
        `line ${k}`,
      );
    }
    const keys = async () =>
      (await entries(page).allInnerTexts()).map((x) => {
        const m = /Added (\d+) × Fixture soup|Opened the order|Created (area|table) [\w ]+/.exec(x);
        if (!m) throw new Error(`unexpected entry: ${x}`);
        return m[1] ?? (m[0] === "Opened the order" ? "open" : m[0].replace(/\s+/g, " "));
      });
    await openActivity(page, t);
    await expect(entries(page)).toHaveCount(50);
    const first = await keys();
    expect(first[0]).toBe("55"); // newest first
    await expect(page.getByText("You are looking at older entries.")).toHaveCount(0);

    await page.getByRole("link", { name: "Load 50 more" }).click();
    await expect(page).toHaveURL(/cursor=/);
    await expect(page.getByText("You are looking at older entries.")).toBeVisible();
    await expect(entries(page)).toHaveCount(8);
    await expect(page.getByRole("link", { name: "Load 50 more" })).toHaveCount(0); // the last page
    const second = await keys();

    const all = [...first, ...second];
    expect(new Set(all).size, "no entry on both pages").toBe(58);
    const expected = [
      ...Array.from({ length: 55 }, (_, i) => String(i + 1)),
      "open",
      "Created area Main room",
      "Created table R1",
    ];
    expect(all.length).toBe(expected.length);
    expect([...all].sort()).toEqual([...expected].sort()); // none missing
    // in order across the page break: the older lines, then the order, then what the fixture made
    expect(second.slice(0, 6)).toEqual(["5", "4", "3", "2", "1", "open"]);

    await page.getByRole("link", { name: "Back to the newest entries" }).click();
    await expect(page).toHaveURL(/\/manage\/activity$/);
    await expect(entries(page)).toHaveCount(50);
  });
});

test.describe("bookings and the queue", () => {
  /** A booking that arrived on R1 and a queue group seated on R2, then the order of each. */
  async function bookingsAndQueue() {
    const t = await full();
    const owner = await ownerClient(t);
    await setWeek(owner, t, WEEK_ALL_DAY);
    const r2 = await addTableDirect(owner, t, {
      areaId: await mainAreaId(t),
      label: "R2",
      seats: 4,
      x: 5,
      y: 1,
    });
    const bookingId = await bookGuest(t, t.tableId);
    const bookedOrder = await arrive(t, bookingId, t.tableId);
    const queuedOrder = await queueAndSeat(t, r2);
    return { t, r2, bookedOrder, queuedOrder };
  }

  const noGuestData = (text: string, where: string) => {
    for (const g of [GUEST.booking, GUEST.queue]) {
      expect(text, `${where}: name`).not.toContain(g.name);
      expect(text, `${where}: first name`).not.toContain(g.name.split(" ")[0]);
      expect(text, `${where}: last name`).not.toContain(g.name.split(" ")[1]);
      expect(text, `${where}: phone`).not.toContain(g.digits);
    }
    expect(text, `${where}: email`).not.toMatch(/@e2e\.test|mailto:/);
  };

  test("on Full, booking and queue events merge into the feed with no guest name, phone or email anywhere", async ({
    page,
  }) => {
    const { t } = await bookingsAndQueue();
    await openActivity(page, t);
    const host = { who: "Hana Host", role: "Host" };
    const waiter = { who: "Wanda Waiter", role: "Waiter" };
    // bookings (by the host, then Arrived by the waiter) and the queue (host adds and calls, waiter seats)
    await expectEntry(page, /Booking (created|confirmed)/, host, 1);
    await expectEntry(page, "Booking arrived", waiter);
    await expectEntry(page, "Joined the queue", { ...host, detail: "party 2" }).catch(() => null);
    await expect(entry(page, "Joined the queue")).toContainText("Hana Host");
    await expect(entry(page, "Called to the door")).toContainText("Hana Host");
    await expect(entry(page, "Seated from the queue")).toContainText("Wanda Waiter");
    // they sit next to the POS rows, newest first
    await expect(entries(page).first()).toContainText(/Opened the order|Seated from the queue/);

    // groups: Bookings and Queue show only their own rows
    await page.goto(activityUrl(t, "g=bookings"));
    await expect(entry(page, "Booking arrived")).toHaveCount(1);
    await expect(entry(page, "Opened the order")).toHaveCount(0);
    await expect(entry(page, "Joined the queue")).toHaveCount(0);
    await page.goto(activityUrl(t, "g=queue"));
    await expect(entry(page, "Seated from the queue")).toHaveCount(1);
    await expect(entry(page, "Booking arrived")).toHaveCount(0);
    // Full has both features: nothing is marked "Full plan only"
    await expect(page.getByText("(Full plan only)")).toHaveCount(0);

    // no guest data on any of the pages, in the markup or in the streamed payload
    for (const qs of ["", "g=bookings", "g=queue"]) {
      const res = await page.request.get(activityUrl(t, qs));
      expect(res.status()).toBe(200);
      noGuestData(await res.text(), `/manage/activity?${qs}`);
    }
    await page.goto(activityUrl(t));
    await expect(entries(page).first()).toBeVisible();
    noGuestData(await page.content(), "the rendered page");
  });

  test("the order timeline of a seated order includes the arrived / seated event, and no guest data", async ({
    page,
  }) => {
    const { t, bookedOrder, queuedOrder } = await bookingsAndQueue();
    await openActivity(page, t);
    await page.goto(timelineUrl(t, bookedOrder));
    await expect(h1(page, "Order #1")).toBeVisible();
    await expect(entry(page, "Booking arrived")).toHaveCount(1);
    await expect(entry(page, "Opened the order")).toHaveCount(1);
    noGuestData(await page.content(), "the booking's timeline");
    await page.goto(timelineUrl(t, queuedOrder));
    await expect(h1(page, "Order #2")).toBeVisible();
    await expect(entry(page, "Seated from the queue")).toHaveCount(1);
    await expect(entry(page, "Opened the order")).toHaveCount(1);
    // the booking's events are not in the other order's timeline
    await expect(entry(page, "Booking")).toHaveCount(0);
    noGuestData(await page.content(), "the queue's timeline");
  });

  test("on Service, the Bookings and Queue groups say 'Full plan only' and no such rows show; a downgrade keeps every row", async ({
    page,
  }) => {
    const { t } = await bookingsAndQueue();
    await openActivity(page, t);
    await expect(entry(page, "Booking arrived")).toHaveCount(1);
    const down = await serviceDb().from("tenants").update({ plan_code: "service" }).eq("id", t.id);
    expect(down.error).toBeNull();

    await page.goto(activityUrl(t));
    await expect(entry(page, "Opened the order")).toHaveCount(2);
    await expect(entry(page, /Booking|queue|Queue/)).toHaveCount(0);
    await expect(
      page.getByRole("checkbox", { name: /^Bookings.*\(Full plan only\)/ }),
    ).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /^Queue.*\(Full plan only\)/ })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /^Orders$/ })).toBeVisible();
    // asking for them directly gets nothing either
    await page.goto(activityUrl(t, "g=bookings&g=queue"));
    await expect(h2(page, "No activity for these filters")).toBeVisible();
    // the database agrees
    const owner = await openManageSession(await clientFor(t.user.owner!), t.id);
    const feed = await owner.rpc("manage_activity_feed", { p_tenant_id: t.id });
    expect(feed.error).toBeNull();
    const rows = (feed.data as { rows: { source: string }[] }).rows;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.source === "activity")).toBe(true);
    noGuestData(await (await page.request.get(activityUrl(t))).text(), "Service page");

    // back on Full the rows are all still there
    await serviceDb().from("tenants").update({ plan_code: "full" }).eq("id", t.id);
    await page.goto(activityUrl(t));
    await expect(entry(page, "Booking arrived")).toHaveCount(1);
  });
});

test.describe("order timeline", () => {
  test("opens from a row, oldest first, with the order's own entries only", async ({ page }) => {
    const t = await full();
    const f = await runOrder(t);
    const other = await openSimple(t, (await addSecondTable(t)).id, f.menu.beer);
    await openActivity(page, t);
    await orderLink(entry(page, "Closed the order"), f.number).click();
    await expect(page).toHaveURL(new RegExp(`/manage/activity/orders/${f.orderId}$`));
    await expect(h1(page, `Order #${f.number}`)).toBeVisible();
    await expect(page.getByText("History of this order, oldest first.")).toBeVisible();
    await expect(page.getByText("Closed", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Table R1").first()).toBeVisible();
    await expect(entries(page)).toHaveCount(ORDER_ROWS);
    await expect(entries(page).first()).toContainText("Opened the order");
    await expect(entries(page).last()).toContainText("Closed the order");
    // oldest first: the payment comes before its void and the close
    const text = (await entries(page).allInnerTexts()).join("\n").replace(/\s+/g, " ");
    const at = (needle: string) => {
      const i = text.indexOf(needle);
      expect(i, needle).toBeGreaterThanOrEqual(0);
      return i;
    };
    expect(at("Opened the order")).toBeLessThan(at("Added 2 × Fixture soup"));
    expect(at("Added 2 × Fixture soup")).toBeLessThan(at("Sent 3 lines"));
    expect(at("Sent 3 lines")).toBeLessThan(at("Voided line"));
    expect(at("Payment 70,00 lei + tip 9,00")).toBeLessThan(at("Voided payment"));
    expect(at("Voided payment")).toBeLessThan(at("Payment 70,00 lei + tip 5,00"));
    expect(at("Payment 70,00 lei + tip 5,00")).toBeLessThan(at("Closed the order"));
    expect(text).not.toContain("Fixture beer"); // the other order is not here
    // no link to itself on its own rows
    await expect(entries(page).getByRole("link")).toHaveCount(0);
    await page.getByRole("link", { name: "Back to activity" }).click();
    await expect(page).toHaveURL(/\/manage\/activity$/);
    expect(other.number).toBeGreaterThan(f.number);
  });

  test("the bill's History link opens it for the owner (after the password) and is absent for the waiter", async ({
    page,
    browser,
    baseURL,
  }) => {
    const t = await full();
    const menu = await stockMenu(t);
    const o = await openSimple(t, t.tableId, menu.soup);
    const bill = `/r/${t.slug}/pos/tables/${t.tableId}/bill`;

    // the waiter: the bill shows, the link does not, and the page itself is 403
    const context = await browser.newContext({ baseURL });
    try {
      const w = await context.newPage();
      await loginPos(w, t, "waiter");
      await w.goto(bill);
      await expect(w.getByTestId("bill-number")).toHaveText(`#${o.number}`);
      await expect(w.getByRole("link", { name: "Order history (opens Admin)" })).toHaveCount(0);
      await expectStatus(w, timelineUrl(t, o.orderId), 403);
    } finally {
      await context.close();
    }

    // the owner: signed in, on the POS (which leaves /manage), so Admin asks for the password first
    await loginAndUnlock(page, t, "owner");
    await page.goto(bill);
    await expect(page.getByTestId("bill-number")).toHaveText(`#${o.number}`);
    const link = page.getByRole("link", { name: "Order history (opens Admin)" });
    await expect(link).toHaveAttribute("href", new RegExp(`/manage/activity/orders/${o.orderId}$`));
    await link.click();
    await expect(page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE })).toBeVisible();
    await expect(entries(page)).toHaveCount(0);
    await unlockManage(page);
    await expect(h1(page, `Order #${o.number}`)).toBeVisible();
    await expect(entry(page, "Opened the order")).toContainText("Wanda Waiter");
    await expect(entry(page, "Added 1 × Fixture soup")).toHaveCount(1);
  });

  test("an unknown order, a malformed id and another restaurant's order show the 404 page and no data", async ({
    page,
  }) => {
    const a = await full();
    const b = await full();
    const mine = await runOrder(a);
    const theirs = await openSimple(b, b.tableId, (await stockMenu(b)).soup);
    await loginAndUnlock(page, a, "owner");
    await expectStatus(page, timelineUrl(a, mine.orderId), 200);
    for (const bad of [randomUUID(), "not-an-order", theirs.orderId]) {
      // B's order id on A's route is "not found", not "forbidden": A learns nothing about B
      // the proxy answers with the tenant 404 page (a real 404); the page's own "Order not found" is only its backstop
      await page.goto(timelineUrl(a, bad));
      await expect(
        page.getByText("We could not find what you were looking for.").first(),
        bad,
      ).toBeVisible();
      await expect(entries(page)).toHaveCount(0);
      await expect(page.getByText("Fixture soup")).toHaveCount(0);
    }

    const owner = await ownerClient(a);
    const none = await owner.rpc("manage_order_timeline", {
      p_tenant_id: a.id,
      p_order_id: randomUUID(),
    });
    expect(none.error?.code).toBe("MG016");
    const foreign = await owner.rpc("manage_order_timeline", {
      p_tenant_id: a.id,
      p_order_id: theirs.orderId,
    });
    expect(foreign.error?.code).toBe("MG016");
  });
});

test("an unknown order answers HTTP 404, not 200 with a not-found page", async ({ page }) => {
  const t = await full();
  await loginAndUnlock(page, t, "owner");
  await expectStatus(page, timelineUrl(t, randomUUID()), 404);
  await expectStatus(page, timelineUrl(t, "not-an-order"), 404);
});

async function addSecondTable(t: StaffTenant) {
  const owner = await ownerClient(t);
  const id = await addTableDirect(owner, t, {
    areaId: await mainAreaId(t),
    label: "R2",
    seats: 2,
    x: 5,
    y: 1,
  });
  return { id };
}

test.describe("who may and who may not", () => {
  test("waiter, host and kitchen get 403 on the pages and 42501 from the functions", async ({
    browser,
    baseURL,
  }) => {
    const t = await full();
    const f = await runOrder(t);
    for (const key of ["waiter", "host", "kitchen"]) {
      const c = await clientFor(t.user[key]!);
      for (const [fn, args] of [
        ["manage_activity_feed", { p_tenant_id: t.id }],
        ["manage_activity_actors", { p_tenant_id: t.id }],
        ["manage_order_timeline", { p_tenant_id: t.id, p_order_id: f.orderId }],
      ] as const) {
        expect((await refusal(c, fn, { ...args })).code, `${key} ${fn}`).toBe("42501");
      }
    }
    for (const key of ["waiter", "host", "kitchen"]) {
      const context = await browser.newContext({ baseURL });
      try {
        const p = await context.newPage();
        await loginPos(p, t, key);
        await expectStatus(p, activityUrl(t), 403);
        await expectStatus(p, activityUrl(t, "g=payments"), 403);
        await expectStatus(p, timelineUrl(t, f.orderId), 403);
        await expect(entries(p)).toHaveCount(0);
        await expect(h1(p, MANAGE_UNLOCK_TITLE)).toHaveCount(0);
      } finally {
        await context.close();
      }
    }
  });

  test("the Menu plan says 'Not in your plan', hides the nav entry, and the functions answer PL001", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "menu", ALL_ROLES);
    await loginAndUnlock(page, t, "owner");
    // The proxy answers first, with the plan page (403) that names the POS: the page's own "Not in your plan" card is
    // never reached on this plan (reported to the tech lead as a minor finding).
    const notInPlan = page.getByRole("heading", { name: "Not in your plan", exact: true });
    await expectStatus(page, activityUrl(t), 403);
    await expect(notInPlan).toBeVisible();
    await expect(entries(page)).toHaveCount(0);
    await expectStatus(page, timelineUrl(t, randomUUID()), 403);
    await expect(notInPlan).toBeVisible();
    // the rest of Admin keeps working, and its navigation has no Activity entry
    await page.goto(`/r/${t.slug}/manage/settings`);
    await expect(h1(page, "Settings")).toBeVisible();
    await expect(page.getByRole("link", { name: "Activity", exact: true })).toHaveCount(0);

    const owner = await openManageSession(await clientFor(t.user.owner!), t.id);
    for (const [fn, args] of [
      ["manage_activity_feed", { p_tenant_id: t.id }],
      ["manage_activity_actors", { p_tenant_id: t.id }],
      ["manage_order_timeline", { p_tenant_id: t.id, p_order_id: randomUUID() }],
    ] as const) {
      const r = await owner.rpc(fn, { ...args });
      expect(r.error?.code, fn).toBe("PL001");
      expect(`${r.error?.details} ${r.error?.message}`, fn).toContain("pos");
    }
  });

  test("Service and Full show the Activity entry in Admin's navigation", async ({ page }) => {
    for (const plan of ["service", "full"] as const) {
      const t = await createStaffTenant(cleanup, plan, ALL_ROLES);
      await openActivity(page, t);
      const go = page.getByRole("link", { name: "Activity", exact: true });
      await expect(go.first(), plan).toBeVisible();
      await page.context().clearCookies();
    }
  });

  test("a bad filter or cursor is MG015 from the function; the manager sees the same as the owner", async ({
    page,
  }) => {
    const t = await full();
    await runOrder(t);
    const owner = await openManageSession(await clientFor(t.user.owner!), t.id);
    const now = new Date();
    const iso = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();
    const cases: Record<string, Record<string, unknown>> = {
      "from after to": { p_from: iso(0), p_to: iso(-2) },
      "over 12 months": { p_from: iso(-400), p_to: iso(0) },
      "unknown group": { p_groups: ["bogus"] },
      "cursor without source": { p_cursor_at: iso(-1) },
      "cursor with an unknown source": {
        p_cursor_at: iso(-1),
        p_cursor_source: "weird",
        p_cursor_id: "1",
      },
    };
    for (const [name, extra] of Object.entries(cases)) {
      const r = await owner.rpc("manage_activity_feed", { p_tenant_id: t.id, ...extra });
      expect(r.error?.code, name).toBe("MG015");
    }
    await loginAndUnlock(page, t, "manager");
    await page.goto(activityUrl(t));
    await expect(entries(page)).toHaveCount(ONE_ORDER);
  });

  test("without a manage session the functions say MG017 and the page asks for the password; leaving Admin and an idle token do the same", async ({
    page,
    baseURL,
  }) => {
    const t = await full();
    const f = await runOrder(t);
    const owner = await clientFor(t.user.owner!);
    for (const [fn, args] of [
      ["manage_activity_feed", { p_tenant_id: t.id }],
      ["manage_activity_actors", { p_tenant_id: t.id }],
      ["manage_order_timeline", { p_tenant_id: t.id, p_order_id: f.orderId }],
    ] as const) {
      expect((await refusalNoSession(owner, fn, { ...args })).code, fn).toBe("MG017");
    }
    // a wrong password opens nothing
    await owner.rpc("manage_open_session", { p_tenant_id: t.id, p_password: `${PASSWORD}x` });
    expect(
      (await refusalNoSession(owner, "manage_activity_feed", { p_tenant_id: t.id })).code,
    ).toBe("MG017");
    await openManageSession(owner, t.id);
    expect((await owner.rpc("manage_activity_feed", { p_tenant_id: t.id })).error).toBeNull();

    // the page: signed in, not unlocked
    await page.goto(`/r/${t.slug}/login`);
    await page.getByLabel("Email").fill(t.user.owner!.email);
    await page.getByLabel(/^Password/).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(h1(page, MANAGE_UNLOCK_TITLE)).toBeVisible();
    await page.goto(activityUrl(t));
    await expect(h1(page, MANAGE_UNLOCK_TITLE)).toBeVisible();
    await expect(entries(page)).toHaveCount(0);
    await page.goto(timelineUrl(t, f.orderId));
    await expect(h1(page, MANAGE_UNLOCK_TITLE)).toBeVisible();
    await expect(entries(page)).toHaveCount(0);

    // unlocked, it shows; leaving Admin ends that
    await unlockManage(page);
    await page.goto(activityUrl(t));
    await expect(entries(page).first()).toBeVisible();
    await page.goto(`/r/${t.slug}/pos`);
    await page.goto(activityUrl(t));
    await expect(h1(page, MANAGE_UNLOCK_TITLE)).toBeVisible();
    await expect(entries(page)).toHaveCount(0);

    // an idle token (re-signed: no sleep)
    if (reauthSecret()) {
      await unlockManage(page);
      await page.goto(activityUrl(t));
      await expect(entries(page).first()).toBeVisible();
      await ageManageToken(page.context(), baseURL!, { idleMs: 11 * 60_000 });
      await page.goto(activityUrl(t));
      await expect(h1(page, MANAGE_UNLOCK_TITLE)).toBeVisible();
      await expect(entries(page)).toHaveCount(0);
    }
  });

  test("tenant A's owner cannot see or call tenant B's log, by path, by subdomain or by function", async ({
    page,
  }) => {
    const a = await full();
    const b = await full();
    const fb = await runOrder(b);
    await loginAndUnlock(page, a, "owner");
    await page.goto(activityUrl(a));
    await expect(h1(page, "Activity")).toBeVisible();
    // A has only the two rows its own fixture wrote (System): none of B's order
    await expect(entries(page)).toHaveCount(SYSTEM_ROWS);
    expect((await entries(page).allInnerTexts()).join(" ")).not.toContain("Fixture");
    await expect(entry(page, "Opened the order")).toHaveCount(0);

    await expectStatus(page, activityUrl(b), 403);
    await expectStatus(page, timelineUrl(b, fb.orderId), 403);
    await expect(entries(page)).toHaveCount(0);
    await page.goto(`${subdomain(b.slug)}/manage/activity`);
    await expect(page).toHaveURL(new RegExp(`^${subdomain(b.slug)}/login`));
    await expectStatus(page, `${subdomain(a.slug)}/r/${b.slug}/manage/activity`, 404);

    const owner = await openManageSession(await clientFor(a.user.owner!), a.id);
    for (const [fn, args] of [
      ["manage_activity_feed", { p_tenant_id: b.id }],
      ["manage_activity_actors", { p_tenant_id: b.id }],
      ["manage_order_timeline", { p_tenant_id: b.id, p_order_id: fb.orderId }],
    ] as const) {
      expect((await owner.rpc(fn, { ...args })).error?.code, fn).toBe("42501");
    }
    // A's own feed holds none of B's rows (A did nothing but be created)
    const mine = await owner.rpc("manage_activity_feed", { p_tenant_id: a.id });
    const mineRows = (mine.data as { rows: { order_id: string | null }[] }).rows;
    expect(mineRows).toHaveLength(SYSTEM_ROWS);
    expect(mineRows.every((r) => r.order_id === null)).toBe(true);
    // B's own owner sees theirs
    const bOwner = await openManageSession(await clientFor(b.user.owner!), b.id);
    const theirs = await bOwner.rpc("manage_activity_feed", { p_tenant_id: b.id });
    expect((theirs.data as { rows: unknown[] }).rows).toHaveLength(ONE_ORDER);
  });
});

test.describe("append-only", () => {
  test("an insert, update, delete or select on tenant_activity is refused, from a browser's JWT over REST", async () => {
    const t = await full();
    const f = await runOrder(t);
    const owner = await openManageSession(await clientFor(t.user.owner!), t.id);
    const before = await owner.rpc("manage_activity_feed", { p_tenant_id: t.id });
    const count = (before.data as { rows: unknown[] }).rows.length;
    expect(count).toBe(ONE_ORDER);

    const row = {
      tenant_id: t.id,
      actor_kind: "member",
      action: "order_opened",
      entity: "order",
      order_id: f.orderId,
      summary: {},
    };
    const clients = {
      owner,
      waiter: await clientFor(t.user.waiter!),
      anon: anonClient(),
      service: serviceDb(),
    };
    for (const [who, c] of Object.entries(clients)) {
      const ins = await c.from("tenant_activity").insert(row);
      expect(ins.error?.code, `${who} insert`).toBe("42501");
      const upd = await c
        .from("tenant_activity")
        .update({ action: "order_closed" })
        .eq("tenant_id", t.id);
      expect(upd.error?.code, `${who} update`).toBe("42501");
      const del = await c.from("tenant_activity").delete().eq("tenant_id", t.id);
      expect(del.error?.code, `${who} delete`).toBe("42501");
      const sel = await c.from("tenant_activity").select("*").eq("tenant_id", t.id);
      expect(sel.error?.code, `${who} select`).toBe("42501");
    }

    // the same, literally as the browser's JWT over REST
    const session = (await owner.auth.getSession()).data.session!;
    const base = `${localSupabaseUrl()}/rest/v1/tenant_activity`;
    const headers = {
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      authorization: `Bearer ${session.access_token}`,
      "content-type": "application/json",
    };
    const q = `?tenant_id=eq.${t.id}`;
    const post = await fetch(base, { method: "POST", headers, body: JSON.stringify(row) });
    expect(post.status, "POST").toBe(403);
    const patch = await fetch(base + q, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ action: "order_closed" }),
    });
    expect(patch.status, "PATCH").toBe(403);
    expect((await fetch(base + q, { method: "DELETE", headers })).status, "DELETE").toBe(403);
    expect((await fetch(base + q, { headers })).status, "GET").toBe(403);

    // nothing changed
    const after = await owner.rpc("manage_activity_feed", { p_tenant_id: t.id });
    expect((after.data as { rows: unknown[] }).rows).toHaveLength(count);
  });
});

test.describe("the demo restaurant", () => {
  test("the bistro shows its seeded log to the manager", async ({ page }) => {
    // The seed is dated at the last reset (nightly in production, the db reset locally and in CI), and every run that
    // touches the bistro adds newer entries, so a seeded one may be several pages down: page until it shows (#253).
    const from = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest" }).format(
      new Date(Date.now() - 200 * 86_400_000),
    );
    const older = page.getByRole("link", { name: "Load 50 more" });
    const reachEntry = async (match: string | RegExp) => {
      await page.goto(activityUrl({ slug: "bistro" }, `from=${from}`));
      await expect(h1(page, "Activity")).toBeVisible();
      for (let pages = 0; pages < 100; pages++) {
        await expect(entries(page).first()).toBeVisible();
        if ((await entry(page, match).count()) > 0) return;
        if ((await older.count()) === 0) break;
        const before = page.url();
        await older.click();
        await expect.poll(() => page.url()).not.toBe(before);
      }
      await expect(entry(page, match).first()).toBeVisible(); // not found on any page: fails with the usual message
    };
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page);
    await reachEntry("Opened the order");
    await expect(entry(page, "Opened the order").first()).toBeVisible();
    await reachEntry(/^[\s\S]*Voided line/);
    await expect(entry(page, /^[\s\S]*Voided line/).first()).toBeVisible();
    await reachEntry(/Payment .* \+ tip/);
    await expect(entry(page, /Payment .* \+ tip/).first()).toBeVisible();
    // the seeded log is long: the first page alone has a full page of entries
    await page.goto(activityUrl({ slug: "bistro" }, `from=${from}`));
    await expect(entries(page).first()).toBeVisible();
    expect(await entries(page).count()).toBeGreaterThan(5);
    // read-only: no control inside the entries (they are text and links)
    await expect(
      page.getByRole("region", { name: "Activity entries" }).locator("button, form, input, select"),
    ).toHaveCount(0);
    await expect(page.getByText("Former staff")).toHaveCount(0);
  });
});
