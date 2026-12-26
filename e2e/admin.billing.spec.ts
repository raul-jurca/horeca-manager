import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { adminSignIn, tenantRows } from "./admin-support";
import { adminDate, fillControlled, isoDayIn, untilDone } from "./support/billing";
import { Cleanup, createRestaurant, uniqueId } from "./support/invites";

// Spec 009 amendment 3, AC 20 (Billing). A restaurant of its own (`run-<id>`, created and dropped by the run), on
// desktop and on the 10" tablet (the `admin` and `admin-tablet` projects). Never e2e-format or any shared tenant.

const id = uniqueId();
const SLUG = `run-${id}`;
const NAME = `Run ${id}`;
const TIMEZONE = "Europe/Bucharest"; // the New restaurant form's default

const cleanup = new Cleanup();
cleanup.slugs.push(SLUG);

test.describe("billing by hand", () => {
  test.describe.configure({ mode: "serial" });

  let page: Page;
  let close: () => Promise<void>;
  let billingUrl = "";
  const date = isoDayIn(TIMEZONE, 3);

  test.beforeAll(async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL });
    page = await context.newPage();
    close = () => context.close();
    await adminSignIn(page);
  });
  test.afterAll(async () => {
    try {
      await close?.();
    } finally {
      await cleanup.run();
    }
  });

  const main = () => page.locator("main:visible");

  test("a new restaurant says 'Billing not set' and 'Never marked paid'", async () => {
    const details = await createRestaurant(page, NAME, SLUG);
    billingUrl = `${details}/billing`;
    await main()
      .getByRole("navigation", { name: "Restaurant sections" })
      .getByRole("link", { name: "Billing" })
      .click();
    await expect(page).toHaveURL(new RegExp(`${billingUrl}$`));
    await expect(main().getByText("Billing not set")).toBeVisible();
    await expect(main().getByTestId("last-paid")).toHaveText("Never marked paid");
    // Mark as paid has nothing to advance: off, with the reason.
    await expect(main().getByRole("button", { name: "Mark as paid" })).toBeDisabled();
    await expect(main().getByText("Set a period and a date first.")).toBeVisible();
  });

  test("monthly billing 3 days ahead: the tab and the list say 'Due in 3 days'", async () => {
    await page.goto(billingUrl);
    await untilDone(
      async () => {
        await main().getByLabel("Period").selectOption("monthly");
        await fillControlled(main().getByLabel("Next billing date"), date);
      },
      () =>
        expect(main().getByTestId("billing-preview")).toContainText("Status: Due in 3 days", {
          timeout: 1_000,
        }),
    );
    await main().getByRole("button", { name: "Save billing" }).click();
    await expect(main().getByRole("status").filter({ hasText: "Billing saved." })).toBeVisible();
    await expect(main().getByText("Due in 3 days").first()).toBeVisible();
    await expect(main().getByText(adminDate(date)).first()).toBeVisible();

    await page.goto(`/admin?q=${encodeURIComponent(SLUG)}`);
    const row = tenantRows(page).filter({ hasText: NAME });
    await expect(row).toContainText("Due in 3 days");
    await expect(row).toContainText(adminDate(date));
  });

  test("Mark as paid asks first, names the new date, moves it one month and records who", async () => {
    await page.goto(billingUrl);
    const dialog = page.getByRole("dialog");
    await untilDone(
      () => main().getByRole("button", { name: "Mark as paid" }).click(),
      () => expect(dialog).toBeVisible({ timeout: 1_000 }),
    );
    const next = nextMonth(date);
    await expect(dialog).toContainText(`from ${adminDate(date)} to ${adminDate(next)}`);
    await dialog.getByRole("button", { name: "Yes, mark as paid" }).click();
    await expect(main().getByRole("status").filter({ hasText: "Marked as paid." })).toBeVisible();
    await expect(main().getByTestId("last-paid")).toContainText("Last marked paid:");
    await expect(main().getByTestId("last-paid")).toContainText("by you (admin@platform.test)");
    await expect(main().getByText(adminDate(next)).first()).toBeVisible();
    // A month ahead is not "due soon" any more: only the date shows in the list.
    await page.goto(`/admin?q=${encodeURIComponent(SLUG)}`);
    const row = tenantRows(page).filter({ hasText: NAME });
    await expect(row).toContainText(adminDate(next));
    await expect(row).not.toContainText("Due in");
  });

  test("an overdue date shows 'Overdue by N days', and the Overdue filter lists it", async () => {
    await page.goto(billingUrl);
    await untilDone(
      () => fillControlled(main().getByLabel("Next billing date"), isoDayIn(TIMEZONE, -2)),
      () =>
        expect(main().getByRole("button", { name: "Save billing" })).toBeEnabled({
          timeout: 1_000,
        }),
    );
    await main().getByRole("button", { name: "Save billing" }).click();
    await expect(main().getByRole("status").filter({ hasText: "Billing saved." })).toBeVisible();
    await expect(main().getByText("Overdue by 2 days").first()).toBeVisible();
    await page.goto(`/admin?billing=overdue&q=${encodeURIComponent(SLUG)}`);
    await expect(tenantRows(page).filter({ hasText: NAME })).toContainText("Overdue by 2 days");
    // Overdue locks nothing: the restaurant's public page still works.
    const res = await page.request.get(`/r/${SLUG}`);
    expect(res.status()).toBe(200);
  });

  test("Complimentary shows its badge, hides the period and date, and the filter lists it", async () => {
    await page.goto(billingUrl);
    await untilDone(
      async () => {
        // The input is visually hidden: click its label, and only while it is off, so a retry never turns it back.
        const input = main().getByRole("switch", { name: /Complimentary/ });
        if (!(await input.isChecked()))
          await main().locator("label[for='billing-complimentary']").click();
      },
      () => expect(main().getByLabel("Period")).toHaveCount(0, { timeout: 1_000 }),
    );
    await expect(main().getByLabel("Next billing date")).toHaveCount(0);
    await main().getByRole("button", { name: "Save billing" }).click();
    await expect(main().getByRole("status").filter({ hasText: "Billing saved." })).toBeVisible();
    await expect(main().getByText("Complimentary").first()).toBeVisible();

    await page.goto(`/admin?billing=complimentary&q=${encodeURIComponent(SLUG)}`);
    await expect(tenantRows(page).filter({ hasText: NAME })).toContainText("Complimentary");
    // Another filter does not list it.
    await page.goto(`/admin?billing=overdue&q=${encodeURIComponent(SLUG)}`);
    await expect(tenantRows(page).filter({ hasText: NAME })).toHaveCount(0);
  });

  test("the filters are labelled form fields that work without a script", async () => {
    await page.goto(`/admin?q=${encodeURIComponent(SLUG)}`);
    await page.getByLabel("Billing").selectOption("complimentary");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page).toHaveURL(/billing=complimentary/);
    await expect(tenantRows(page).filter({ hasText: NAME })).toHaveCount(1);
  });

  test("the activity log lists the billing changes and the payment", async () => {
    await page.goto(billingUrl.replace(/\/billing$/, ""));
    const activity = main().getByRole("region", { name: "Activity" });
    await expect(activity).toContainText("Marked as paid");
    await expect(activity).toContainText("Billing changed");
  });
});

/** The same day next month, clamped to the month's last day (the dates here are never past the 28th by more than the clamp). */
function nextMonth(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const index = y * 12 + (m - 1) + 1;
  const ty = Math.floor(index / 12);
  const tm = (index % 12) + 1;
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return `${ty}-${String(tm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}
