import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { test } from "./support/test";
import { Cleanup } from "./support/invites";
import { demoLogin, expectStatus, unlockManage } from "./helpers";
import { ALL } from "./support/manage-tables";
import { guestUrl, tableCode } from "./support/guest-requests";
import { createStaffTenant, loginAndUnlock, loginPos, type StaffTenant } from "./support/staff";

// Spec 008 AC 4, 5 (008b): the Table codes section of /manage/qr, the print view and Replace code. Every test that
// changes something owns a restaurant (`run-<id>`: table R1); the read-only ones use the demo tenant's floor.
test.describe.configure({ timeout: 60_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const qrUrl = (t: Pick<StaffTenant, "slug">) => `/r/${t.slug}/manage/qr`;
const row = (page: import("@playwright/test").Page, label: string) =>
  page
    .getByTestId("table-code-row")
    .filter({ has: page.getByText(`Table ${label}`, { exact: true }) });

test.describe("Table codes in /manage/qr", () => {
  test("a manager sees one row per table under the menu code, grouped by area", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "full", ALL);
    await loginAndUnlock(page, t, "manager");
    await page.goto(qrUrl(t));
    await expect(
      page.getByRole("heading", { level: 1, name: "QR code for the menu" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Table codes" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 3, name: "Main room" })).toBeVisible();
    const r1 = row(page, "R1");
    await expect(r1).toBeVisible();
    await expect(r1.getByRole("img", { name: "QR code for table R1" })).toBeVisible();
    for (const name of [/Download SVG/, /Download PNG/, /Replace code/]) {
      await expect(
        r1.getByRole("link", { name }).or(r1.getByRole("button", { name })),
      ).toBeVisible();
    }
  });

  test("Download SVG and Download PNG (at least 1024 px) carry the table's own code", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "full", ALL);
    await loginAndUnlock(page, t, "manager");
    await page.goto(qrUrl(t));
    const [svg] = await Promise.all([
      page.waitForEvent("download"),
      row(page, "R1")
        .getByRole("link", { name: /Download SVG/ })
        .click(),
    ]);
    expect(svg.suggestedFilename()).toBe(`${t.slug}-table-r1-qr.svg`);
    expect(await readFile(await svg.path(), "utf8")).toContain("<svg");
    const [png] = await Promise.all([
      page.waitForEvent("download"),
      row(page, "R1")
        .getByRole("link", { name: /Download PNG/ })
        .click(),
    ]);
    expect(png.suggestedFilename()).toBe(`${t.slug}-table-r1-qr.png`);
    const bytes = await readFile(await png.path());
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(bytes.readUInt32BE(16)).toBeGreaterThanOrEqual(1024);
    const res = await page.request.get(`/r/${t.slug}/manage/table-codes/${t.tableId}/svg`);
    expect(res.headers()["cache-control"]).toContain("no-store");
  });

  test("Print all opens one A6 card per table: the restaurant, the table, the code and the line to scan", async ({
    page,
  }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page);
    await page.goto("/r/bistro/manage/qr");
    const rows = await page.getByTestId("table-code-row").count();
    expect(rows).toBeGreaterThan(3);
    await page.getByRole("link", { name: "Print all" }).click();
    await expect(page).toHaveURL(/\/manage\/table-codes$/);
    const cards = page.locator(".table-card");
    await expect(cards).toHaveCount(rows);
    await expect(cards.first()).toContainText("Bistro Central");
    await expect(cards.first()).toContainText("Scan to call the waiter or ask for the bill");
    await expect(cards.first().getByRole("img", { name: /^QR code for table / })).toBeVisible();

    // The printed document: one A6 sheet per card and nothing else on it.
    await page.emulateMedia({ media: "print" });
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const sheets = [...pdf.toString("latin1").matchAll(/\/Type\s*\/Page[^s]/g)].length;
    expect(sheets).toBe(rows);
    await page.emulateMedia({ media: "screen" });
  });

  test("Replace code: confirm, the old code stops working at once, the new one is shown", async ({
    page,
    browser,
  }) => {
    const t = await createStaffTenant(cleanup, "full", ALL);
    const { token: before } = await tableCode(t);
    await loginAndUnlock(page, t, "manager");
    await page.goto(qrUrl(t));
    await row(page, "R1")
      .getByRole("button", { name: /Replace code/ })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("The old code stops working at once. Print the new one.");
    await dialog.getByRole("button", { name: "Keep the old code" }).click();
    await expect(dialog).toHaveCount(0);
    expect((await tableCode(t)).token).toBe(before);

    await row(page, "R1")
      .getByRole("button", { name: /Replace code/ })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Replace code", exact: true })
      .click();
    await expect(
      page.getByText("The code of table R1 was replaced. Print the new one."),
    ).toBeVisible();
    await expect(row(page, "R1")).toContainText("Replaced");

    const after = (await tableCode(t)).token;
    expect(after).not.toBe(before);
    const guest = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": "198.51.100.91" } });
    try {
      const phone = await guest.newPage();
      await phone.goto(guestUrl(t, before));
      await expect(
        phone.getByRole("heading", { level: 1, name: "This code no longer works" }),
      ).toBeVisible();
      await phone.goto(guestUrl(t, after));
      await expect(phone.getByTestId("table-label")).toHaveText("Table R1");
    } finally {
      await guest.close();
    }
  });

  test("Service plan: the section is one line and the menu code stays; the print view and downloads are 403", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "service", ALL);
    await loginAndUnlock(page, t, "manager");
    await page.goto(qrUrl(t));
    await expect(
      page.getByRole("heading", { level: 1, name: "QR code for the menu" }),
    ).toBeVisible();
    await expect(page.getByTestId("table-codes-locked")).toHaveText(
      "Table codes come with the Full plan.",
    );
    await expect(page.getByRole("link", { name: "Download SVG" })).toHaveCount(1); // the menu code's own
    await expect(page.getByRole("link", { name: "Print all" })).toHaveCount(0);
    await expectStatus(page, `/r/${t.slug}/manage/table-codes`, 403);
    const res = await page.request.get(`/r/${t.slug}/manage/table-codes/${t.tableId}/svg`, {
      maxRedirects: 0,
    });
    expect(res.status()).toBe(403);
  });

  test("a waiter and a signed-out visitor never get a code", async ({ page, request }) => {
    const t = await createStaffTenant(cleanup, "full", ALL);
    const signedOut = await request.get(`/r/${t.slug}/manage/table-codes/${t.tableId}/svg`, {
      maxRedirects: 0,
    });
    expect(signedOut.status()).toBe(307);
    await loginPos(page, t, "waiter");
    for (const path of ["", "/tables", `/tables/${t.tableId}/svg`, `/tables/${t.tableId}/png`]) {
      const res = await page.request.get(`/r/${t.slug}/manage/qr${path}`, { maxRedirects: 0 });
      expect(res.status(), path).toBe(403);
      expect(await res.text()).not.toContain("<svg");
    }
  });

  test("a manager of another restaurant cannot download this restaurant's table code", async ({
    page,
  }) => {
    const a = await createStaffTenant(cleanup, "full", ALL);
    const b = await createStaffTenant(cleanup, "full", ALL);
    await loginAndUnlock(page, b, "manager");
    const own = await page.request.get(`/r/${b.slug}/manage/table-codes/${a.tableId}/svg`, {
      maxRedirects: 0,
    });
    expect(own.status()).toBe(404);
    const foreign = await page.request.get(`/r/${a.slug}/manage/table-codes/${a.tableId}/svg`, {
      maxRedirects: 0,
    });
    expect(foreign.status()).toBe(403);
  });
});

test.describe("the demo login page", () => {
  test("offers 'Try it as a guest at table S2', which opens the guest page in a new tab", async ({
    page,
    context,
  }) => {
    await page.goto("/r/bistro/login");
    const link = page.getByRole("link", { name: /Try it as a guest at table S2/ });
    await expect(link).toHaveAttribute("target", "_blank");
    const [guest] = await Promise.all([context.waitForEvent("page"), link.click()]);
    await expect(guest.getByTestId("table-label")).toHaveText("Table S2");
    await expect(guest.getByRole("button", { name: "Call the waiter" })).toBeEnabled();
    await guest.close();
  });

  test("another restaurant's login page has no such link", async ({ page }) => {
    await page.goto("/r/barul-vechi/login");
    await expect(page.getByRole("link", { name: /Try it as a guest/ })).toHaveCount(0);
  });
});
