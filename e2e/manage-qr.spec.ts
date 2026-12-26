import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { test } from "./support/test";
import { demoLogin, emailLogin, subdomain, unlockManage, MANAGE_LANDING } from "./helpers";

// The page also lists a code per table (spec 008): the restaurant's own code is the region named by its heading.
const menuCode = (page: import("@playwright/test").Page) =>
  page.getByRole("region", { name: "QR code for the menu" });

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

test.describe("QR code for managers", () => {
  test("manager sees the QR code, the menu URL and the manage nav link", async ({ page }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page, /\/r\/bistro\/manage$/);
    await page
      .getByRole("navigation", { name: "Admin" })
      .getByRole("link", { name: "QR code" })
      .click();
    await expect(page).toHaveURL(/\/r\/bistro\/manage\/qr$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "QR code for the menu" }),
    ).toBeVisible();
    const img = page.getByRole("img", { name: /QR code that opens the menu of Bistro Central/ });
    await expect(img).toBeVisible();
    // Rendered, not a broken image.
    await expect
      .poll(() => img.evaluate((el) => (el as unknown as { naturalWidth: number }).naturalWidth))
      .toBeGreaterThan(0);
    await expect(page.getByText(`${SITE}/r/bistro/menu`, { exact: true })).toBeVisible();
    await expect(page.getByText("Scan for the menu")).toBeVisible();
    await expect(page.getByRole("button", { name: "Print" })).toBeVisible();
  });

  test("Download SVG saves bistro-menu-qr.svg with svg content", async ({ page }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page);
    await page.goto("/r/bistro/manage/qr");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      menuCode(page).getByRole("link", { name: "Download SVG" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("bistro-menu-qr.svg");
    const path = await download.path();
    const body = await readFile(path, "utf8");
    expect(body).toContain("<svg");
  });

  test("Download PNG saves bistro-menu-qr.png, a real PNG of at least 1024 px", async ({
    page,
  }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page);
    await page.goto("/r/bistro/manage/qr");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      menuCode(page).getByRole("link", { name: "Download PNG" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("bistro-menu-qr.png");
    const bytes = await readFile(await download.path());
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(bytes.readUInt32BE(16)).toBeGreaterThanOrEqual(1024); // IHDR width
    expect(bytes.readUInt32BE(20)).toBeGreaterThanOrEqual(1024); // IHDR height
  });

  test("download routes send the right headers", async ({ page }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page);
    const svg = await page.request.get("/r/bistro/manage/qr/svg");
    expect(svg.status()).toBe(200);
    expect(svg.headers()["content-type"]).toContain("image/svg+xml");
    expect(svg.headers()["content-disposition"]).toContain('filename="bistro-menu-qr.svg"');
    const png = await page.request.get("/r/bistro/manage/qr/png");
    expect(png.status()).toBe(200);
    expect(png.headers()["content-type"]).toContain("image/png");
    expect(png.headers()["content-disposition"]).toContain('filename="bistro-menu-qr.png"');
  });

  test("manager works on the subdomain too", async ({ page }) => {
    await demoLogin(page, "bistro", "manager", "subdomain");
    await unlockManage(page);
    await page.goto(`${subdomain("bistro")}/manage/qr`);
    await expect(
      page.getByRole("heading", { level: 1, name: "QR code for the menu" }),
    ).toBeVisible();
    const res = await page.request.get(`${subdomain("bistro")}/manage/qr/svg`);
    expect(res.status()).toBe(200);
  });
});

test.describe("QR code is forbidden to others", () => {
  test("a waiter gets 403 on the page and on both downloads", async ({ page }) => {
    await demoLogin(page, "bistro", "waiter");
    for (const path of ["", "/svg", "/png"]) {
      const res = await page.request.get(`/r/bistro/manage/qr${path}`, { maxRedirects: 0 });
      expect(res.status(), `qr${path}`).toBe(403);
      const body = await res.text();
      expect(body).not.toContain("<svg");
      expect(body).not.toContain("Scan for the menu");
    }
  });

  test("signed out: the page and both downloads redirect to login", async ({ request }) => {
    for (const path of ["", "/svg", "/png"]) {
      const res = await request.get(`/r/bistro/manage/qr${path}`, { maxRedirects: 0 });
      expect(res.status(), `qr${path}`).toBe(307);
      expect(res.headers()["location"]).toMatch(/\/r\/bistro\/login\?next=/);
    }
  });

  test("signed out on the subdomain: redirect stays on the subdomain", async ({ request }) => {
    const res = await request.get(`${subdomain("bistro")}/manage/qr/svg`, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()["location"]).toContain(`${subdomain("bistro")}/login`);
  });

  test("a manager of another tenant cannot use bistro's QR routes", async ({ page }) => {
    await emailLogin(page, "barul-vechi", "manager@barul-vechi.demo", "path", MANAGE_LANDING);
    for (const path of ["", "/svg", "/png"]) {
      const res = await page.request.get(`/r/bistro/manage/qr${path}`, { maxRedirects: 0 });
      expect(res.status(), `qr${path}`).toBe(403);
      expect(await res.text()).not.toContain("<svg");
    }
  });
});
