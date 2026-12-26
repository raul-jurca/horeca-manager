import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./support/test";
import { MANAGE_UNLOCK_TITLE, PASSWORD, expectStatus, subdomain, unlockManage } from "./helpers";
import { demoLogin } from "./helpers";
import { watchHydration } from "./support/hydration";
import { Cleanup, serviceDb } from "./support/invites";
import { addItem as addMenuItem, setWeek, type HourRow } from "./support/manage-menu";
import {
  TZ,
  addDays,
  addSentLine,
  changeCurrency,
  chartRow,
  closeBill,
  currencyBlock,
  instantAt,
  kpi,
  openOrder,
  statsUrl,
  stockMenu,
  topItems,
  ymdIn,
} from "./support/manage-stats";
import {
  ageManageToken,
  clientFor,
  createStaffTenant,
  loginAndUnlock,
  loginPos,
  openManageSession,
  reauthSecret,
  refusalNoSession,
  refusal,
  type MemberSeed,
  type StaffTenant,
} from "./support/staff";
import { addCategory } from "./support/manage-menu";

// Spec 006 AC 30-35 and 38 (plan D4): the dashboard of /manage. A fixture day is built through the POS definers
// (support/manage-stats.ts); only closed_at is moved with the service role, so a bill can sit at 09:20 or at 01:30.
// Every test builds a restaurant of its own (run-<id>), so desktop and tablet run side by side. Money is the
// default format of a new tenant: "208,00 lei".
test.describe.configure({ timeout: 120_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const MEMBERS: MemberSeed[] = [
  { key: "owner", role: "owner", name: "Olga Owner" },
  { key: "manager", role: "manager", name: "Mara Manager" },
  { key: "waiter", role: "waiter", name: "Wanda Waiter" },
];
const ALL_ROLES: MemberSeed[] = [
  ...MEMBERS,
  { key: "host", role: "host", name: "Hana Host" },
  { key: "kitchen", role: "kitchen", name: "Kai Kitchen" },
];

const dayFmt = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
/** "Fri 25 Dec", as the page prints a service day. */
const dayLabel = (ymd: string) => dayFmt.format(new Date(`${ymd}T12:00:00Z`)).replace(",", "");

const heading = (page: Page, name: string, level = 2) =>
  page.getByRole("heading", { level, name, exact: true });
const upTo = (page: Page) => page.getByText(/^Up to \d\d:\d\d$/);

/**
 * The fixture day. Revenue is the sum of the payments without the tip and without the voided payment.
 *   today 09:20  B1  2 guests  soup x2 + steak     = 70,00   payments: 70,00 (tip 9,00) VOIDED, 70,00 (tip 5,00)
 *   today 09:50  B2  3 guests  steak x2 + beer x3  = 110,00  payments: 80,00 (the steaks) + 30,00 (tip 2,00)
 *   today 13:05  B3  1 guest   beer x2 + cake      = 28,00   payment: 28,00 (tip 3,00); a cake x5 line VOIDED
 *   yesterday 20:00 B4  2 guests  steak            = 40,00
 *   still open: soup x3 sent (never in the numbers); the table is occupied.
 */
async function fixtureDay(t: StaffTenant) {
  const menu = await stockMenu(t);
  const today = ymdIn(TZ);
  const yesterday = addDays(today, -1);
  await closeBill(t, {
    guests: 2,
    lines: [
      { item: menu.soup, qty: 2 },
      { item: menu.steak, qty: 1 },
    ],
    payments: [
      { amount: 7000, tip: 900, voided: true },
      { amount: 7000, tip: 500 },
    ],
    closedAt: { ymd: today, hh: 9, mm: 20 },
  });
  await closeBill(t, {
    guests: 3,
    lines: [
      { item: menu.steak, qty: 2 },
      { item: menu.beer, qty: 3 },
    ],
    payments: [
      { amount: 8000, items: [{ line: 0, qty: 2 }] }, // the two steaks, then the rest
      { amount: 3000, tip: 200 },
    ],
    closedAt: { ymd: today, hh: 9, mm: 50 },
  });
  await closeBill(t, {
    guests: 1,
    lines: [
      { item: menu.beer, qty: 2 },
      { item: menu.cake, qty: 1 },
      { item: menu.cake, qty: 5, voided: true },
    ],
    payments: [{ amount: 2800, tip: 300 }],
    closedAt: { ymd: today, hh: 13, mm: 5 },
  });
  await closeBill(t, {
    guests: 2,
    lines: [{ item: menu.steak, qty: 1 }],
    payments: [{ amount: 4000 }],
    closedAt: { ymd: yesterday, hh: 20, mm: 0 },
  });
  const waiter = await clientFor(t.user.waiter!);
  const open = await openOrder(waiter, t, 2);
  await addSentLine(t, open, menu.soup, 3);
  return { menu, today, yesterday };
}

async function expectTodayFigures(page: Page, scope: Locator | Page) {
  await expect(kpi(scope, "Revenue")).toHaveText("208,00 lei");
  await expect(kpi(scope, "Tips")).toHaveText("10,00 lei");
  await expect(kpi(scope, "Closed bills")).toHaveText("3");
  await expect(kpi(scope, "Covers")).toHaveText("6");
  await expect(kpi(scope, "Average bill")).toHaveText("69,33 lei");
  await expect(kpi(scope, "Average per cover")).toHaveText("34,67 lei");
}

test.describe("today", () => {
  test("exact numbers on a fixture day: revenue without tips, voided line and payment out, hours, top items", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "full", MEMBERS);
    const { today } = await fixtureDay(t);
    const hydrated = watchHydration(page);
    await loginAndUnlock(page, t, "owner");
    await page.goto(statsUrl(t));

    await expect(heading(page, "Dashboard", 1)).toBeVisible();
    await expect(page.getByText(`Today, ${dayLabel(today)}`)).toBeVisible();
    await expectTodayFigures(page, page);
    await expect(page.getByText("3 closed bills", { exact: true }).first()).toBeVisible();
    // the order left open (a sent line, no payment) occupies the only table and adds nothing
    await expect(page.getByText("1 of 1", { exact: true })).toBeVisible();
    await expect(upTo(page)).toBeVisible();
    await expect(page.getByText("Amounts in RON")).toHaveCount(1); // present for assistive tech only (one currency)
    await expect(page.getByText(/never added across currencies/)).toHaveCount(0);

    // The current hour reads "In progress, …", so a row may carry that prefix depending on when the test runs.
    // The table alternative of the hour chart: the hour a bill was closed in, not opened in.
    const hours = page.getByRole("table", { name: "Revenue by hour (RON)" });
    await expect(chartRow(hours, "09:00–10:00").getByRole("cell")).toHaveText([
      "180,00 lei",
      /^(In progress, )?2 closed bills/,
    ]);
    await expect(chartRow(hours, "13:00–14:00").getByRole("cell")).toHaveText([
      "28,00 lei",
      /^(In progress, )?1 closed bill/,
    ]);
    await expect(chartRow(hours, "11:00–12:00").getByRole("cell")).toHaveText([
      "0,00 lei",
      /^(In progress, )?0 closed bills/,
    ]);
    // yesterday's 20:00 bill is not here (the 20:00 row exists only as a zero when the clock is past it)
    await expect(hours.getByRole("row").filter({ hasText: "40,00 lei" })).toHaveCount(0);

    // Top items by quantity, from the lines of closed, paid bills: no voided cake, no open-order soup.
    await expect(topItems(page)).toHaveText([
      /^Fixture beer\s*5$/,
      /^Fixture steak\s*3$/,
      /^Fixture soup\s*2$/,
      /^Fixture cake\s*1$/,
    ]);

    // The day before is one click away, and tomorrow does not exist.
    await expect(page.getByRole("link", { name: "Next day" })).toHaveCount(0);
    await expect(page.getByText("You are at the latest period")).toHaveCount(1);
    await page.getByRole("link", { name: "Previous day" }).click();
    await expect(page).toHaveURL(new RegExp(`day=${addDays(today, -1)}`));
    await expect(page.getByText(dayLabel(addDays(today, -1)), { exact: true })).toBeVisible();
    await expect(kpi(page, "Revenue")).toHaveText("40,00 lei");
    await expect(kpi(page, "Closed bills")).toHaveText("1");
    await expect(kpi(page, "Covers")).toHaveText("2");
    await expect(kpi(page, "Tips")).toHaveText("0,00 lei");
    await expect(
      chartRow(page.getByRole("table", { name: "Revenue by hour (RON)" }), "20:00–21:00").getByRole(
        "cell",
      ),
    ).toHaveText(["40,00 lei", /^1 closed bill/]);
    await expect(page.getByText("1 of 1", { exact: true })).toHaveCount(0); // "now" belongs to today only
    await page.getByRole("link", { name: "Next day" }).click();
    await expect(page.getByText(`Today, ${dayLabel(today)}`)).toBeVisible();
    await expectTodayFigures(page, page);
    hydrated();
  });

  test("an empty day says so and still states when it was computed", async ({ page }) => {
    const t = await createStaffTenant(cleanup, "service", MEMBERS);
    await loginAndUnlock(page, t, "owner");
    await page.goto(statsUrl(t));
    await expect(page.getByText("No closed bills yet today.")).toBeVisible();
    await expect(upTo(page)).toBeVisible();
    await expect(page.getByText("0 of 1", { exact: true })).toBeVisible();
    await expect(kpi(page, "Revenue")).toHaveCount(0);
    // another empty day uses its own words
    await page.goto(statsUrl(t, `day=${addDays(ymdIn(TZ), -2)}`));
    await expect(page.getByText("No closed bills on this day.")).toBeVisible();
  });

  test("a bill closed now appears after Refresh, in the hour in progress", async ({ page }) => {
    const t = await createStaffTenant(cleanup, "service", MEMBERS);
    const menu = await stockMenu(t);
    await loginAndUnlock(page, t, "owner");
    await page.goto(statsUrl(t));
    await expect(page.getByText("No closed bills yet today.")).toBeVisible();
    await closeBill(t, {
      guests: 2,
      lines: [{ item: menu.steak, qty: 1 }],
      payments: [{ amount: 4000, tip: 100 }],
    });
    await page.getByRole("link", { name: "Refresh" }).click();
    await expect(kpi(page, "Revenue")).toHaveText("40,00 lei");
    await expect(kpi(page, "Tips")).toHaveText("1,00 lei");
    // the current hour is named by text, not by colour
    const hours = page.getByRole("table", { name: "Revenue by hour (RON)" });
    await expect(hours.getByRole("cell", { name: /^In progress, 1 closed bill$/ })).toBeVisible();
    await expect(page.getByText(/The dashed bar is the hour in progress/)).toBeVisible();
  });
});

test.describe("week and month", () => {
  test("per-day bars include the fixture day, totals match, previous and next work, next is off at today", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "full", MEMBERS);
    const { today, yesterday } = await fixtureDay(t);
    await loginAndUnlock(page, t, "owner");
    await page.goto(statsUrl(t));
    await page
      .getByRole("navigation", { name: "Period" })
      .getByRole("link", { name: "Week" })
      .click();
    await expect(page).toHaveURL(/period=week/);

    // today + yesterday: 208 + 40
    await expect(kpi(page, "Revenue")).toHaveText("248,00 lei");
    await expect(kpi(page, "Tips")).toHaveText("10,00 lei");
    await expect(kpi(page, "Closed bills")).toHaveText("4");
    await expect(kpi(page, "Covers")).toHaveText("8");
    await expect(kpi(page, "Average bill")).toHaveText("62,00 lei");
    await expect(kpi(page, "Average per cover")).toHaveText("31,00 lei");
    await expect(upTo(page)).toBeVisible();

    const days = page.getByRole("table", { name: "Revenue by day (RON)" });
    await expect(days.getByRole("row")).toHaveCount(8); // the header and 7 service days, empty ones as zeros
    await expect(chartRow(days, dayLabel(today)).getByRole("cell")).toHaveText([
      "208,00 lei",
      "3 closed bills",
    ]);
    await expect(chartRow(days, dayLabel(yesterday)).getByRole("cell")).toHaveText([
      "40,00 lei",
      "1 closed bill",
    ]);
    await expect(chartRow(days, dayLabel(addDays(today, -4))).getByRole("cell")).toHaveText([
      "0,00 lei",
      "0 closed bills",
    ]);
    await expect(topItems(page)).toHaveText([
      /^Fixture beer\s*5$/,
      /^Fixture steak\s*4$/,
      /^Fixture soup\s*2$/,
      /^Fixture cake\s*1$/,
    ]);

    // the period ends today: no way forward
    await expect(page.getByRole("link", { name: "Next 7 days" })).toHaveCount(0);
    await expect(page.getByText("You are at the latest period")).toHaveCount(1);

    // back one week: nothing there; forward again: the same numbers as before
    await page.getByRole("link", { name: "Previous 7 days" }).click();
    await expect(page).toHaveURL(new RegExp(`anchor=${addDays(today, -7)}`));
    await expect(page.getByText("No closed bills in this period.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Next 7 days" })).toBeVisible();
    await page.getByRole("link", { name: "Next 7 days" }).click();
    await expect(page).toHaveURL(/period=week$/);
    await expect(kpi(page, "Revenue")).toHaveText("248,00 lei");

    // the month: the same two days among 30
    await page
      .getByRole("navigation", { name: "Period" })
      .getByRole("link", { name: "Month" })
      .click();
    await expect(kpi(page, "Revenue")).toHaveText("248,00 lei");
    await expect(kpi(page, "Closed bills")).toHaveText("4");
    await expect(kpi(page, "Tips")).toHaveText("10,00 lei");
    const month = page.getByRole("table", { name: "Revenue by day (RON)" });
    await expect(month.getByRole("row")).toHaveCount(31);
    await expect(chartRow(month, dayLabel(today)).getByRole("cell")).toHaveText([
      "208,00 lei",
      "3 closed bills",
    ]);
    await expect(chartRow(month, dayLabel(yesterday)).getByRole("cell")).toHaveText([
      "40,00 lei",
      "1 closed bill",
    ]);
    await expect(page.getByRole("link", { name: "Next 30 days" })).toHaveCount(0);
    await page.getByRole("link", { name: "Previous 30 days" }).click();
    await expect(page.getByText("No closed bills in this period.")).toBeVisible();
    await page.getByRole("link", { name: "Next 30 days" }).click();
    await expect(kpi(page, "Revenue")).toHaveText("248,00 lei");
  });

  test("the manager sees the same numbers as the owner", async ({ page }) => {
    const t = await createStaffTenant(cleanup, "full", MEMBERS);
    await fixtureDay(t);
    await loginAndUnlock(page, t, "manager");
    await page.goto(statsUrl(t));
    await expectTodayFigures(page, page);
  });
});

test.describe("the service day", () => {
  test("a bill closed after midnight inside an overnight opening counts for the previous day", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "full", MEMBERS);
    const menu = await stockMenu(t);
    const owner = await clientFor(t.user.owner!);
    // D is three days ago: closed_at is set with the service role to 01:30, 20:00 and 03:00 of D (see closeBill).
    const d = addDays(ymdIn(TZ), -3);
    await closeBill(t, {
      guests: 2,
      lines: [{ item: menu.beer, qty: 1 }],
      payments: [{ amount: 1000 }],
      closedAt: { ymd: d, hh: 1, mm: 30 }, // inside the row of D-1 (18:00 to 02:00): the service day D-1
    });
    await closeBill(t, {
      guests: 1,
      lines: [{ item: menu.beer, qty: 2 }],
      payments: [{ amount: 2000 }],
      closedAt: { ymd: d, hh: 20, mm: 0 }, // inside the row of D: day D
    });
    await closeBill(t, {
      guests: 1,
      lines: [{ item: menu.beer, qty: 3 }],
      payments: [{ amount: 3000, tip: 100 }],
      closedAt: { ymd: d, hh: 3, mm: 0 }, // between two rows: the calendar day D
    });
    const week: HourRow[] = Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      opens_at: "18:00",
      closes_at: "02:00",
    }));
    await setWeek(owner, t, week);

    // by the definer
    await openManageSession(owner, t.id);
    const before = await owner.rpc("stats_day", { p_tenant_id: t.id, p_day: addDays(d, -1) });
    expect(before.error).toBeNull();
    expect(before.data).toMatchObject({
      currencies: [{ currency: "RON", revenue_minor: 1000, bills: 1, covers: 2 }],
    });
    const same = await owner.rpc("stats_day", { p_tenant_id: t.id, p_day: d });
    expect(same.data).toMatchObject({
      currencies: [{ currency: "RON", revenue_minor: 5000, tips_minor: 100, bills: 2, covers: 2 }],
    });

    // and on the page
    await loginAndUnlock(page, t, "owner");
    await page.goto(statsUrl(t, `period=today&day=${addDays(d, -1)}`));
    await expect(kpi(page, "Revenue")).toHaveText("10,00 lei");
    await expect(kpi(page, "Closed bills")).toHaveText("1");
    await expect(
      chartRow(page.getByRole("table", { name: "Revenue by hour (RON)" }), "01:00–02:00").getByRole(
        "cell",
      ),
    ).toHaveText(["10,00 lei", /^1 closed bill/]);
    await page.goto(statsUrl(t, `period=today&day=${d}`));
    await expect(kpi(page, "Revenue")).toHaveText("50,00 lei");
    await expect(kpi(page, "Closed bills")).toHaveText("2");
    // the week of the page agrees with the definers: D-1 has 1 bill, D has 2
    await page.goto(statsUrl(t, `period=week&anchor=${addDays(d, 1)}`));
    const days = page.getByRole("table", { name: "Revenue by day (RON)" });
    await expect(chartRow(days, dayLabel(addDays(d, -1))).getByRole("cell")).toHaveText([
      "10,00 lei",
      "1 closed bill",
    ]);
    await expect(chartRow(days, dayLabel(d)).getByRole("cell")).toHaveText([
      "50,00 lei",
      "2 closed bills",
    ]);
  });
});

test.describe("currencies", () => {
  test("two currencies show as two blocks and never as one total", async ({ page }) => {
    const t = await createStaffTenant(cleanup, "full", MEMBERS);
    const menu = await stockMenu(t);
    const today = ymdIn(TZ);
    // a currency change is a platform-admin action (no tenant-side path), so the service role does it, between two
    // bills: an item made afterwards takes the new currency from the tenant, like any item after a change would.
    await closeBill(t, {
      guests: 2,
      lines: [
        { item: menu.steak, qty: 1 },
        { item: menu.soup, qty: 2 },
      ],
      payments: [{ amount: 7000, tip: 500 }],
      closedAt: { ymd: today, hh: 9, mm: 0 },
    });
    await changeCurrency(t, "EUR", "€");
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Euro");
    const wine = {
      id: await addMenuItem(owner, t, cat, "Euro wine", 2500),
      name: "Euro wine",
      price: 2500,
    };
    await closeBill(t, {
      guests: 1,
      lines: [{ item: wine, qty: 2 }],
      payments: [{ amount: 5000, tip: 250 }],
      closedAt: { ymd: today, hh: 10, mm: 0 },
    });

    await loginAndUnlock(page, t, "owner");
    await page.goto(statsUrl(t));
    await expect(page.getByText(/never added across currencies/)).toBeVisible();
    await expect(heading(page, "Amounts in EUR")).toBeVisible();
    await expect(heading(page, "Amounts in RON")).toBeVisible();
    await expect(kpi(page, "Revenue")).toHaveCount(2);
    const eur = currencyBlock(page, "EUR");
    const ron = currencyBlock(page, "RON");
    await expect(kpi(eur, "Revenue")).toHaveText("50,00 €");
    await expect(kpi(eur, "Tips")).toHaveText("2,50 €");
    await expect(kpi(eur, "Covers")).toHaveText("1");
    await expect(kpi(ron, "Revenue")).toHaveText("70,00 RON"); // the old currency is named by its code
    await expect(kpi(ron, "Tips")).toHaveText("5,00 RON");
    await expect(kpi(ron, "Covers")).toHaveText("2");
    await expect(topItems(eur)).toHaveText([/^Euro wine\s*2$/]);
    await expect(topItems(ron)).toHaveText([/^Fixture soup\s*2$/, /^Fixture steak\s*1$/]);
    // no figure anywhere adds the two (50 + 70, 2,50 + 5, or 3 covers)
    await expect(page.getByText("120,00")).toHaveCount(0);
    await expect(page.getByText("7,50")).toHaveCount(0);
    await expect(kpi(page, "Covers").filter({ hasText: /^3$/ })).toHaveCount(0);

    // the week: the same two blocks, with their own totals
    await page.goto(statsUrl(t, "period=week"));
    await expect(heading(page, "Amounts in EUR")).toBeVisible();
    await expect(heading(page, "Amounts in RON")).toBeVisible();
    await expect(kpi(currencyBlock(page, "EUR"), "Revenue")).toHaveText("50,00 €");
    await expect(kpi(currencyBlock(page, "RON"), "Revenue")).toHaveText("70,00 RON");
    await expect(kpi(currencyBlock(page, "RON"), "Closed bills")).toHaveText("1");
    await expect(page.getByText("120,00")).toHaveCount(0);
  });
});

test.describe("plans", () => {
  test("Service has Today; Week and Month say 'On the Full plan'; stats_range answers PL001", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "service", MEMBERS);
    await loginAndUnlock(page, t, "owner");
    await page.goto(statsUrl(t));
    await expect(page.getByText("No closed bills yet today.")).toBeVisible();
    const tabs = page.getByRole("navigation", { name: "Period" });
    // the lock is on the tabs from the first view, named by text (AC 31)
    await expect(tabs.getByRole("link", { name: "Week (Full plan)" })).toBeVisible();
    await expect(tabs.getByRole("link", { name: "Month (Full plan)" })).toBeVisible();

    for (const tab of ["Week", "Month"] as const) {
      await tabs.getByRole("link", { name: `${tab} (Full plan)` }).click();
      await expect(page).toHaveURL(new RegExp(`period=${tab.toLowerCase()}`));
      await expect(heading(page, "On the Full plan")).toBeVisible();
      await expect(page.getByText(/Your restaurant is on the Service plan/)).toBeVisible();
      await expect(kpi(page, "Revenue")).toHaveCount(0);
      // on the locked view the tabs carry the lock, named by text
      await expect(tabs.getByRole("link", { name: `${tab} (Full plan)` })).toBeVisible();
    }
    await page.getByRole("link", { name: "Back to today" }).click();
    await expect(page.getByText("No closed bills yet today.")).toBeVisible();

    // the database says the same, to the owner with a session and to the manager
    for (const key of ["owner", "manager"]) {
      const c = await clientFor(t.user[key]!);
      const range = await refusal(c, "stats_range", {
        p_tenant_id: t.id,
        p_from: addDays(ymdIn(TZ), -6),
        p_to: ymdIn(TZ),
      });
      expect(range.code, key).toBe("PL001");
      expect(range.details + range.message, key).toContain("stats_full");
      await openManageSession(c, t.id);
      const day = await c.rpc("stats_day", { p_tenant_id: t.id, p_day: ymdIn(TZ) });
      expect(day.error, key).toBeNull();
    }
  });

  test("Menu says 'Not in your plan' in the stats area and the rest of Admin keeps working", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "menu", MEMBERS);
    await loginAndUnlock(page, t, "owner");
    await page.goto(statsUrl(t));
    await expect(heading(page, "Not in your plan")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Period" })).toHaveCount(0);
    await expect(kpi(page, "Revenue")).toHaveCount(0);
    await expect(page.getByText("No closed bills yet today.")).toHaveCount(0);
    // the same on a Week URL typed by hand
    await page.goto(statsUrl(t, "period=week"));
    await expect(heading(page, "Not in your plan")).toBeVisible();

    const go = page.getByRole("navigation", { name: "Go to" });
    await expect(go.getByRole("link")).toHaveText(["Menu", "Staff", "Settings"]);
    await go.getByRole("link", { name: "Menu" }).click();
    await expect(page).toHaveURL(new RegExp(`/r/${t.slug}/manage/menu$`));
    await expect(heading(page, "Menu", 1)).toBeVisible();
    await page.goto(`/r/${t.slug}/manage/settings`);
    await expect(heading(page, "Settings", 1)).toBeVisible();

    const owner = await clientFor(t.user.owner!);
    const refused = await refusal(owner, "stats_day", {
      p_tenant_id: t.id,
      p_day: ymdIn(TZ),
    });
    expect(refused.code).toBe("PL001");
    expect(refused.details + refused.message).toContain("stats_basic");
  });
});

test.describe("who may and who may not", () => {
  test("waiter, host and kitchen get 403 on the page and 42501 from the functions", async ({
    browser,
    baseURL,
  }) => {
    const t = await createStaffTenant(cleanup, "full", ALL_ROLES);
    const today = ymdIn(TZ);
    for (const key of ["waiter", "host", "kitchen"]) {
      const c = await clientFor(t.user[key]!);
      expect(
        (await refusal(c, "stats_day", { p_tenant_id: t.id, p_day: today })).code,
        `${key} stats_day`,
      ).toBe("42501");
      expect(
        (await refusal(c, "stats_range", { p_tenant_id: t.id, p_from: today, p_to: today })).code,
        `${key} stats_range`,
      ).toBe("42501");
    }
    for (const key of ["waiter", "host", "kitchen"]) {
      const context = await browser.newContext({ baseURL });
      try {
        const p = await context.newPage();
        await loginPos(p, t, key);
        await expectStatus(p, `/r/${t.slug}/manage`, 403);
        await expect(heading(p, MANAGE_UNLOCK_TITLE, 1)).toHaveCount(0);
        await expect(kpi(p, "Revenue")).toHaveCount(0);
        await expectStatus(p, `/r/${t.slug}/manage?period=week`, 403);
      } finally {
        await context.close();
      }
    }
  });

  test("without a manage session the functions say MG017 and the page asks for the password; bad ranges are refused", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "full", MEMBERS);
    const today = ymdIn(TZ);
    const owner = await clientFor(t.user.owner!);
    const day = await refusalNoSession(owner, "stats_day", { p_tenant_id: t.id, p_day: today });
    expect(day.code).toBe("MG017");
    const range = await refusalNoSession(owner, "stats_range", {
      p_tenant_id: t.id,
      p_from: today,
      p_to: today,
    });
    expect(range.code).toBe("MG017");
    // a wrong password opens nothing
    const wrong = await owner.rpc("manage_open_session", {
      p_tenant_id: t.id,
      p_password: `${PASSWORD}x`,
    });
    expect(wrong.data).not.toBe(true);
    expect(
      (await refusalNoSession(owner, "stats_day", { p_tenant_id: t.id, p_day: today })).code,
    ).toBe("MG017");

    await openManageSession(owner, t.id);
    expect((await owner.rpc("stats_day", { p_tenant_id: t.id, p_day: today })).error).toBeNull();
    for (const [from, to] of [
      [addDays(today, -40), today], // 41 days
      [today, addDays(today, -1)], // from after to
    ] as const) {
      const bad = await owner.rpc("stats_range", { p_tenant_id: t.id, p_from: from, p_to: to });
      expect(bad.error?.code, `${from}..${to}`).toBe("22023");
    }

    // the page: signed in but not unlocked, the dashboard shows the password form and no numbers
    await page.goto(`/r/${t.slug}/login`);
    await page.getByLabel("Email").fill(t.user.owner!.email);
    await page.getByLabel(/^Password/).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(heading(page, MANAGE_UNLOCK_TITLE, 1)).toBeVisible();
    await page.goto(statsUrl(t));
    await expect(heading(page, MANAGE_UNLOCK_TITLE, 1)).toBeVisible();
    await expect(kpi(page, "Revenue")).toHaveCount(0);
    await expect(upTo(page)).toHaveCount(0);
  });

  test("leaving /manage ends the access: the dashboard asks for the password again", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "full", MEMBERS);
    await loginAndUnlock(page, t, "owner");
    await page.goto(statsUrl(t));
    await expect(page.getByText("No closed bills yet today.")).toBeVisible();
    // a top-level visit to the POS revokes the token
    await page.goto(`/r/${t.slug}/pos`);
    await page.goto(statsUrl(t));
    await expect(heading(page, MANAGE_UNLOCK_TITLE, 1)).toBeVisible();
    await expect(kpi(page, "Revenue")).toHaveCount(0);
    await unlockManage(page);
    await expect(page.getByText("No closed bills yet today.")).toBeVisible();
  });

  test("an idle token expires: the dashboard asks again and shows nothing", async ({
    page,
    baseURL,
  }) => {
    test.skip(!reauthSecret(), "needs REAUTH_TOKEN_SECRET (CI sets it) to re-sign the cookie");
    const t = await createStaffTenant(cleanup, "full", MEMBERS);
    await loginAndUnlock(page, t, "owner");
    await page.goto(statsUrl(t));
    await expect(page.getByText("No closed bills yet today.")).toBeVisible();
    await ageManageToken(page.context(), baseURL!, { idleMs: 11 * 60_000 });
    await page.goto(statsUrl(t));
    await expect(heading(page, MANAGE_UNLOCK_TITLE, 1)).toBeVisible();
    await expect(page.getByText("No closed bills yet today.")).toHaveCount(0);
  });

  test("tenant A's owner cannot see or call tenant B's stats, by path, by subdomain or by function", async ({
    page,
  }) => {
    const a = await createStaffTenant(cleanup, "full", MEMBERS);
    const b = await createStaffTenant(cleanup, "full", MEMBERS);
    await fixtureDay(b);
    await loginAndUnlock(page, a, "owner");
    await page.goto(statsUrl(a));
    await expect(page.getByText("No closed bills yet today.")).toBeVisible(); // A is empty: B's bills are not A's

    await expectStatus(page, `/r/${b.slug}/manage`, 403);
    await expectStatus(page, `/r/${b.slug}/manage?period=week`, 403);
    await expect(kpi(page, "Revenue")).toHaveCount(0);
    await page.goto(`${subdomain(b.slug)}/manage`);
    await expect(page).toHaveURL(new RegExp(`^${subdomain(b.slug)}/login`));
    await expectStatus(page, `${subdomain(a.slug)}/r/${b.slug}/manage`, 404);

    const owner = await clientFor(a.user.owner!);
    await openManageSession(owner, a.id);
    const today = ymdIn(TZ);
    expect((await owner.rpc("stats_day", { p_tenant_id: b.id, p_day: today })).error?.code).toBe(
      "42501",
    );
    expect(
      (await owner.rpc("stats_range", { p_tenant_id: b.id, p_from: today, p_to: today })).error
        ?.code,
    ).toBe("42501");
    // B's own owner does see the numbers (the fixture is real)
    const bOwner = await clientFor(b.user.owner!);
    await openManageSession(bOwner, b.id);
    const mine = await bOwner.rpc("stats_day", { p_tenant_id: b.id, p_day: today });
    expect(mine.data).toMatchObject({ currencies: [{ revenue_minor: 20800, bills: 3 }] });
  });
});

test.describe("the demo restaurant", () => {
  test("the manager sees the five seeded bills on Today, read-only", async ({ page }) => {
    // The bills were seeded at the last reset of the demo (nightly in production, the db reset locally and in CI).
    const db = serviceDb();
    const seeded = await db
      .from("orders")
      .select("closed_at")
      .eq("tenant_id", "10000000-0000-0000-0000-000000000001")
      .eq("status", "closed")
      .order("closed_at", { ascending: false });
    if (seeded.error) throw new Error(seeded.error.message);
    // Spec 006 AC 35: after a reset today's numbers are not zero. Skip nothing: when the local db was reset on an
    // earlier day, look at the day of the newest closed bill instead of today.
    const newest = new Date(seeded.data[0]!.closed_at as string);
    const day = ymdIn(TZ, newest);
    // The same service day as the definer's: closed bills of that local day (the demo has hours; the five seeded
    // bills are 20 minutes apart, so a midnight edge is the only way this count could differ from the page's).
    const from = instantAt(TZ, day, 0);
    const to = instantAt(TZ, addDays(day, 1), 0);
    const count = seeded.data.filter((o) => {
      const at = new Date(o.closed_at as string).toISOString();
      return at >= from && at < to;
    }).length;
    expect(count).toBeGreaterThanOrEqual(5);

    await demoLogin(page, "bistro", "manager");
    await unlockManage(page);
    await page.goto(`/r/bistro/manage?period=today&day=${day}`);
    await expect(heading(page, "Dashboard", 1)).toBeVisible();
    await expect(upTo(page)).toBeVisible();
    await expect(kpi(page, "Closed bills")).toHaveText(String(count));
    await expect(kpi(page, "Tips")).not.toHaveText(/^0,00/);
    await expect(topItems(page)).not.toHaveCount(0);
    // read-only: no form control on the page (the tabs, steppers and Refresh are links)
    await expect(
      page.getByRole("main").locator("input:not([type=hidden]), select, textarea"),
    ).toHaveCount(0);
  });
});

// #239: a phone must not scroll the page sideways. The dashboard once measured 410 px at 390 px (the chart's
// hidden data table was `position: absolute` with no positioned ancestor). Every manage page is checked.
test.describe("on a phone (390 px)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("no /manage page is wider than the screen", async ({ page }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page);
    const paths = [
      "",
      "?period=week",
      "?period=month",
      "/menu",
      "/menu/public",
      "/tables",
      "/qr",
      "/staff",
      "/settings",
      "/activity",
    ];
    for (const path of paths) {
      await page.goto(`/r/bistro/manage${path}`);
      await expect(page.getByRole("button", { name: "Close now" })).toBeVisible();
      // The dashboard streams in after the shell; measure only once its own heading (not the skeleton) is there.
      if (path === "" || path.startsWith("?"))
        await expect(heading(page, "Dashboard", 1)).toBeVisible();
      const widths = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        screen: document.documentElement.clientWidth,
      }));
      expect(widths.page, `/manage${path} scrollWidth`).toBeLessThanOrEqual(widths.screen);
      expect(widths.screen).toBe(390);
    }
  });
});
