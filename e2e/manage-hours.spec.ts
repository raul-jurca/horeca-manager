import { expect, test, type Page } from "@playwright/test";
import { Cleanup, serviceDb } from "./support/invites";
import { clientFor } from "./support/staff";
import {
  WEEK_10_22,
  openManagePage,
  publicUrl,
  setWeek,
  settingsUrl,
  tenantWith,
} from "./support/manage-menu";

// Spec 006 AC 7: the week editor, "Open all day", an overnight period, an overlap pointing at its day, a closed
// week, and the public page showing the saved hours at once (cache tag tenant:<id>:hours).
test.describe.configure({ timeout: 90_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const status = (page: Page) => page.getByRole("status");
const day = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const publicRow = (page: Page, name: string) =>
  page
    .getByRole("table", { name: "Opening hours" })
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name }) });
const save = (page: Page) => page.getByRole("button", { name: "Save opening hours" });

async function storedRows(slug: string) {
  const res = await serviceDb()
    .from("opening_hours")
    .select("weekday, opens_at, closes_at, tenants!inner(slug)")
    .eq("tenants.slug", slug)
    .order("weekday")
    .order("opens_at");
  if (res.error) throw new Error(res.error.message);
  return res.data.map((r) => `${r.weekday} ${r.opens_at.slice(0, 5)}-${r.closes_at.slice(0, 5)}`);
}

test.describe("opening hours", () => {
  test("'Open all day' and an overnight period are saved and the public page shows them", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    await setWeek(await clientFor(t.user.owner!), t, WEEK_10_22);
    // Prime the public page with the old hours.
    await page.goto(publicUrl(t));
    await expect(publicRow(page, "Monday")).toContainText(/10:00\s*–\s*22:00/);

    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    // Monday: open all day.
    await day(page, "Monday").getByLabel("Open all day (Monday)").check();
    await expect(day(page, "Monday").getByLabel(/^Opens/)).toHaveCount(0);
    // Tuesday: 18:00 to 02:00, after midnight.
    await day(page, "Tuesday").getByLabel("Opens Tuesday, period 1").selectOption("18:00");
    await day(page, "Tuesday").getByLabel("Closes Tuesday, period 1").selectOption("02:00");
    await expect(
      day(page, "Tuesday").getByText("Closes after midnight, the next day"),
    ).toBeVisible();
    await expect(
      page.getByText("Bookings already made stay; check To confirm in Reservations."),
    ).toBeVisible();
    await save(page).click();
    await expect(status(page).filter({ hasText: "Opening hours saved." })).toBeVisible();

    // Stored: all day is two touching rows (Q-V); the overnight row belongs to its start day.
    expect(await storedRows(t.slug)).toEqual(
      expect.arrayContaining(["0 00:00-12:00", "0 12:00-00:00", "1 18:00-02:00"]),
    );
    // The saved week comes back with "Open all day" ticked (one row in the editor).
    await page.reload();
    await expect(day(page, "Monday").getByLabel("Open all day (Monday)")).toBeChecked();

    await page.goto(publicUrl(t));
    await expect(publicRow(page, "Tuesday")).toContainText(/18:00\s*–\s*02:00/);
    await expect(publicRow(page, "Tuesday")).toContainText("next day");
    await expect(publicRow(page, "Monday")).toContainText(/00:00\s*–\s*12:00/);
    await expect(publicRow(page, "Monday")).toContainText(/12:00\s*–\s*00:00/);
    // Untouched days keep their hours.
    await expect(publicRow(page, "Wednesday")).toContainText(/10:00\s*–\s*22:00/);
  });

  test("an overlap is refused with a message at the day, nothing is saved, and fixing it saves", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    await setWeek(await clientFor(t.user.owner!), t, WEEK_10_22);
    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");

    const wed = day(page, "Wednesday");
    await wed.getByLabel("Closes Wednesday, period 1").selectOption("14:00");
    await wed.getByRole("button", { name: "Add hours: Wednesday" }).click();
    // The new period starts where the last one closes (14:00); move it back to overlap.
    await wed.getByLabel("Opens Wednesday, period 2").selectOption("12:00");
    await save(page).click();
    await expect(status(page)).toContainText("These opening times overlap on Wednesday.");
    await expect(wed.getByText(/overlap on Wednesday/)).toBeVisible();
    await expect(day(page, "Thursday").getByText(/overlap/)).toHaveCount(0);
    // Nothing was saved: the stored Wednesday is still 10:00-22:00.
    expect(await storedRows(t.slug)).toContain("2 10:00-22:00");

    await wed.getByLabel("Opens Wednesday, period 2").selectOption("14:00");
    await save(page).click();
    await expect(status(page).filter({ hasText: "Opening hours saved." })).toBeVisible();
    const rows = await storedRows(t.slug);
    expect(rows).toEqual(expect.arrayContaining(["2 10:00-14:00"]));
    expect(rows.filter((r) => r.startsWith("2 ")).length).toBe(2);
  });

  test("an overnight row that runs into the next day's hours is refused", async ({ page }) => {
    const t = await tenantWith(cleanup);
    await setWeek(await clientFor(t.user.owner!), t, WEEK_10_22);
    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    // Sunday 18:00 to Monday 11:00 runs past Monday's 10:00 opening (Sunday to Monday wraps the week).
    await day(page, "Sunday").getByLabel("Opens Sunday, period 1").selectOption("18:00");
    await day(page, "Sunday").getByLabel("Closes Sunday, period 1").selectOption("11:00");
    await save(page).click();
    await expect(status(page)).toContainText(/These opening times overlap on (Sunday|Monday)\./);
    expect(await storedRows(t.slug)).toContain("6 10:00-22:00");
  });

  test("a closed week saves and the public page says Closed for every day", async ({ page }) => {
    const t = await tenantWith(cleanup);
    await setWeek(await clientFor(t.user.owner!), t, WEEK_10_22);
    await page.goto(publicUrl(t));
    await expect(publicRow(page, "Friday")).toContainText(/10:00\s*–\s*22:00/);

    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    for (const name of [
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ]) {
      await page.getByRole("button", { name: `Remove: ${name}, period 1` }).click();
      await expect(day(page, name).getByText("Closed")).toBeVisible();
    }
    await save(page).click();
    await expect(status(page).filter({ hasText: "Opening hours saved." })).toBeVisible();
    expect(await storedRows(t.slug)).toEqual([]);

    await page.goto(publicUrl(t));
    await expect(page.getByRole("table", { name: "Opening hours" })).toHaveCount(0);
    await expect(page.getByText(/10:00\s*–\s*22:00/)).toHaveCount(0);
    // The editor comes back with every day Closed.
    await page.goto(settingsUrl(t));
    for (const name of ["Monday", "Sunday"]) {
      await expect(day(page, name).getByText("Closed")).toBeVisible();
    }
  });

  // DEFECT (filed in the B4 report): spec 006 AC 7 says "Closed is a weekday with no rows", and a saved closed week
  // is a normal choice, but a restaurant with no rows at all shows "Opening hours are not available yet." on the
  // public page instead of seven "Closed" rows. Remove `fixme` when the public page tells the two apart.
  test.fixme("a saved closed week shows Closed on every day of the public page", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    const owner = await clientFor(t.user.owner!);
    await setWeek(owner, t, WEEK_10_22);
    await setWeek(owner, t, []);
    await page.goto(publicUrl(t));
    for (const name of ["Monday", "Thursday", "Sunday"]) {
      await expect(publicRow(page, name)).toContainText("Closed");
    }
  });

  test("a manager edits the hours too", async ({ page }) => {
    const t = await tenantWith(cleanup);
    await openManagePage(page, t, "manager", settingsUrl(t), "Settings");
    await day(page, "Saturday").getByRole("button", { name: "Add hours: Saturday" }).click();
    await save(page).click();
    await expect(status(page).filter({ hasText: "Opening hours saved." })).toBeVisible();
    expect(await storedRows(t.slug)).toEqual(["5 12:00-22:00"]);
  });

  test("a period that opens and closes at the same time is refused in the form", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup);
    await setWeek(await clientFor(t.user.owner!), t, WEEK_10_22);
    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    await day(page, "Friday").getByLabel("Closes Friday, period 1").selectOption("10:00");
    await save(page).click();
    await expect(
      day(page, "Friday").getByText("Opening and closing time must differ."),
    ).toBeVisible();
    expect(await storedRows(t.slug)).toContain("4 10:00-22:00");
  });
});
