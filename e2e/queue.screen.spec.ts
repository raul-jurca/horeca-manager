import { expect, test } from "@playwright/test";
import {
  DOOR_SLUG,
  SLUG,
  cleanupQueue,
  eventually,
  guestPhone,
  insertEntry,
  setHours,
  isMarked,
  markPage,
} from "./queue-support";

// Spec 005 AC 5 and AC 8: the entrance screen (a TV, no login) shows who is called and the next five with only the
// first word of the name, cut to 12 characters, and never a phone number. It polls every 5 s; the assertions that
// wait for a change nudge it with a focus event.

test.beforeAll(async () => {
  await cleanupQueue();
  await setHours(true);
});
test.afterEach(async () => {
  await cleanupQueue();
  await setHours(true);
});

test.describe("the entrance screen", () => {
  test("shows the called group and the next groups by first word only (at most 12 characters), and no phone", async ({
    page,
    request,
  }) => {
    const phones = [guestPhone(), guestPhone(), guestPhone()];
    // first words: "E2E-Bartholomew" (15, cut to 12), "E2E-Anca", "E2E-Verylongfirstname" (21, cut to 12)
    await insertEntry({
      name: "E2E-Bartholomew Smith",
      party: 3,
      phone: phones[0]!.stored,
      status: "called",
      table: "Q2",
    });
    await insertEntry({ name: "E2E-Anca Marinescu", party: 2, phone: phones[1]!.stored });
    await insertEntry({ name: "E2E-Verylongfirstname Ion", party: 4, phone: phones[2]!.stored });

    await page.goto(`/r/${SLUG}/queue/screen`);
    await expect(page.getByRole("heading", { level: 1, name: "Please come in" })).toBeVisible();
    await expect(page.getByText("E2E-Bartholo", { exact: true })).toBeVisible();
    await expect(page.getByText("3 guests · table Q2")).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Next in line" })).toBeVisible();
    const next = page.getByRole("list").filter({ hasText: "E2E-Anca" });
    await expect(next.getByRole("listitem")).toHaveCount(2);
    await expect(next.getByRole("listitem").first()).toContainText("E2E-Anca");
    await expect(next.getByRole("listitem").first()).toContainText("2 guests");
    await expect(next.getByRole("listitem").first()).toContainText(/~\d|Now|Ask the staff/);
    await expect(next.getByRole("listitem").nth(1)).toContainText("E2E-Verylong");
    await expect(
      page.getByRole("img", { name: "QR code that opens the queue page" }),
    ).toBeVisible();
    await expect(page.getByText("Scan to join the queue")).toBeVisible();
    await expect(page.getByText("E2E Queue")).toBeVisible();

    // the rest of every name never reaches the screen, in the text or in the page data
    const html = await (await request.get(`/r/${SLUG}/queue/screen`)).text();
    for (const text of [await page.locator("body").innerText(), html]) {
      for (const rest of ["Bartholomew", "Smith", "Marinescu", "firstname", "Ion\b"]) {
        expect(text, rest).not.toMatch(new RegExp(rest));
      }
      for (const phone of phones) {
        // the digits of a phone, in any of its written forms
        expect(text).not.toContain(phone.stored.slice(-9));
        expect(text).not.toContain(phone.stored.slice(-9, -3));
      }
    }
    await expect(page.locator('a[href^="tel:"]')).toHaveCount(0);
  });

  test("lists only the next five groups, and a group that joins appears without a reload", async ({
    page,
  }) => {
    for (let i = 1; i <= 6; i++) await insertEntry({ name: `E2E-Wait${i}` });
    await page.goto(`/r/${SLUG}/queue/screen`);
    const items = page.getByRole("list").filter({ hasText: "E2E-Wait1" }).getByRole("listitem");
    await expect(items).toHaveCount(5);
    await expect(page.getByText("E2E-Wait6")).toHaveCount(0);
    await markPage(page);

    // seat the first group away (one fewer ahead) through the fixture: insert a called group instead
    await insertEntry({ name: "E2E-Called", party: 2, status: "called" });
    await eventually(page, async () => {
      await expect(page.getByText("E2E-Called", { exact: true })).toBeVisible({ timeout: 1000 });
    });
    await expect(page.getByText("Nobody is called right now")).toHaveCount(0);
    expect(await isMarked(page)).toBe(true);
  });

  test("an empty queue says nobody is called and nobody is waiting", async ({ page }) => {
    await page.goto(`/r/${SLUG}/queue/screen`);
    await expect(page.getByText("Nobody is called right now")).toBeVisible();
    await expect(page.getByText("Nobody is waiting")).toBeVisible();
    await expect(page.getByText(/A table is free now|Wait now: /)).toBeVisible();
  });

  test("a restaurant's screen is public, never indexed, and shows first names and no phone", async ({
    page,
    request,
  }) => {
    const res = await request.get(`/r/${DOOR_SLUG}/queue/screen`);
    expect(res.status()).toBe(200);
    expect(res.headers()["x-robots-tag"]).toContain("noindex");
    const html = await res.text();
    // Barul Vechi has two waiting groups: Daria Stanciu (+40 721 000 301) and Tudor Lazar
    expect(html).not.toContain("721000301");
    expect(html).not.toContain("Stanciu");
    expect(html).not.toContain("Lazar");

    await page.goto(`/r/${DOOR_SLUG}/queue/screen`);
    const list = page.getByRole("list").filter({ hasText: "Daria" });
    await expect(list.getByRole("listitem").first()).toContainText("Daria");
    await expect(list.getByRole("listitem").nth(1)).toContainText("Tudor");
    expect(await page.locator("body").innerText()).not.toMatch(/Stanciu|Lazar|721 ?000 ?301/);
  });
});
