import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, PORT, emailLogin, root } from "./helpers";
import {
  ADMIN_EMAIL,
  FORMAT_SLUG,
  FORMAT_TENANT_ID,
  OWNER_EMAIL,
  formatCurrencies,
  resetFormatTenant,
} from "./admin-support";

// Spec 009 AC 12. Serial: the currency change is shared state of e2e-format,
// a tenant no other spec uses. The `admin` project resets it before and after.

const DETAILS = `/admin/tenants/${FORMAT_TENANT_ID}`;
const ITEM = "e0000000-0000-0000-0093-000000000001";

/** Sign in as the platform admin and confirm the password; ends on the tenant list. */
async function adminSignIn(page: Page, next = "/admin") {
  await page.goto(`/admin/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // Sign-in lands on the re-auth page (no manage token yet) or straight on the area.
  await page.waitForURL(/\/admin(\/reauth.*|\/tenants\/.*)?$/);
  if (page.url().includes("/admin/reauth")) {
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Confirm" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/admin/reauth"));
  }
}

/**
 * Remove the manage token from the browser. The gate slides the cookie forward on EVERY passing admin
 * request, including the router's RSC prefetches that start right after a page loads. A response that
 * lands after a plain clearCookies() would put the token back (seen in CI, where the server is slower),
 * so wait until the page has no request in flight first.
 */
async function dropReauthCookie(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.context().clearCookies({ name: "hm_admin" });
  expect((await page.context().cookies()).some((c) => c.name === "hm_admin")).toBe(false);
}

async function jsonLd(page: Page): Promise<Record<string, unknown>[]> {
  const bodies = await page.locator('script[type="application/ld+json"]').allTextContents();
  return bodies.map((b) => JSON.parse(b) as Record<string, unknown>);
}

function priceCurrencies(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(priceCurrencies);
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([k, v]) =>
      k === "priceCurrency" && typeof v === "string" ? [v] : priceCurrencies(v),
    );
  }
  return [];
}

test.describe("gates", () => {
  for (const path of ["/admin", "/%61dmin", "/admin/tenants/" + FORMAT_TENANT_ID]) {
    test(`signed out ${path} goes to the login page`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/admin\/login/);
      await expect(page.getByLabel("Email")).toBeVisible();
      await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    });
  }

  test("an encoded /%61dmin is gated at the HTTP level too", async ({ request }) => {
    const res = await request.get("/%61dmin", { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(new URL(res.headers().location!, root).pathname).toBe("/admin/login");
  });

  test("a tenant owner gets 403 on /admin", async ({ page }) => {
    await emailLogin(page, FORMAT_SLUG, OWNER_EMAIL, "path", /\/r\/e2e-format\/(pos|manage)/);
    const res = await page.goto("/admin");
    expect(res?.status()).toBe(403);
    await expect(page.locator("main:visible")).toContainText(/access|denied|permission/i);
    // No data of any restaurant, and the detail page is closed the same way.
    await expect(page.getByText("E2E Format")).toHaveCount(0);
    expect((await page.goto(DETAILS))?.status()).toBe(403);
  });

  test("a tenant owner gets 403 on /%61dmin", async ({ page }) => {
    await emailLogin(page, FORMAT_SLUG, OWNER_EMAIL, "path", /\/r\/e2e-format\/(pos|manage)/);
    expect((await page.goto("/%61dmin"))?.status()).toBe(403);
  });

  test("admin.<root> redirects with 308 to <root>/admin", async ({ request }) => {
    const res = await request.get(`${root}/`, {
      maxRedirects: 0,
      headers: { host: `admin.localhost:${PORT}` },
    });
    expect(res.status()).toBe(308);
    expect(res.headers().location).toBe(`http://localhost:${PORT}/admin`);
  });

  test("admin.<root> keeps the path in the 308", async ({ request }) => {
    const res = await request.get(`${root}/tenants/x?a=1`, {
      maxRedirects: 0,
      headers: { host: `admin.localhost:${PORT}` },
    });
    expect(res.status()).toBe(308);
    const loc = new URL(res.headers().location!);
    expect(loc.origin).toBe(`http://localhost:${PORT}`);
    expect(loc.pathname).toMatch(/^\/admin(\/tenants\/x)?$/);
    expect(loc.search).toBe("?a=1");
  });

  test("/admin on a tenant subdomain is a 404", async ({ request }) => {
    const res = await request.get(`${root}/admin`, {
      maxRedirects: 0,
      headers: { host: `bistro.localhost:${PORT}` },
    });
    expect(res.status()).toBe(404);
  });
});

test.describe("platform admin", () => {
  test.describe.configure({ mode: "serial" });
  // Each test starts from the seeded RON format, so none depends on another's currency change.
  test.beforeEach(resetFormatTenant);

  test("re-auth: without the hm_admin cookie a page sends the admin to /admin/reauth and back", async ({
    page,
  }) => {
    await adminSignIn(page, DETAILS);
    await expect(page).toHaveURL(new RegExp(`${DETAILS}$`));
    await expect(page.getByLabel(/Currency code/)).toBeVisible();

    await dropReauthCookie(page);
    await page.goto(DETAILS);
    await expect(page).toHaveURL(/\/admin\/reauth\?next=/);
    await expect(page.getByLabel("Password")).toBeVisible();

    // A wrong password does not open the area.
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /^Error:/ })).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/reauth/);

    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(page).toHaveURL(new RegExp(`${DETAILS}$`));
    await expect(page.getByLabel(/Currency code/)).toBeVisible();
  });

  test("a currency change without the re-auth cookie is refused", async ({ page }) => {
    await adminSignIn(page, DETAILS);
    const field = page.getByLabel(/Currency code/);
    await field.fill("EUR");
    await dropReauthCookie(page);
    const answered = page.waitForResponse((r) => r.request().method() === "POST");
    await page.getByRole("button", { name: "Save currency" }).click();
    await answered;
    // The server action is gated like a page: it never reports success and nothing changed.
    await expect(page.getByRole("status").filter({ hasText: "Currency changed" })).toHaveCount(0);
    expect(await formatCurrencies()).toEqual({ tenant: "RON", items: ["RON", "RON"] });
    await page.goto(DETAILS);
    await expect(page).toHaveURL(/\/admin\/reauth/);
  });

  test("an invalid currency code is refused in the form and changes nothing", async ({ page }) => {
    await adminSignIn(page, DETAILS);
    await page.getByLabel(/Currency code/).fill("ZZ");
    await expect(page.getByRole("button", { name: "Save currency" })).toBeDisabled();
    await page.getByLabel(/Currency code/).fill("QQQ");
    await expect(page.getByRole("button", { name: "Save currency" })).toBeDisabled();
    expect(await formatCurrencies()).toEqual({ tenant: "RON", items: ["RON", "RON"] });
  });

  test("list, details, change to EUR; public menu, JSON-LD and the closed RON order", async ({
    page,
    browser,
    baseURL,
  }) => {
    await adminSignIn(page);
    const list = page.locator("main:visible");
    const card = list.getByRole("article").filter({ hasText: "E2E Format" });
    await expect(card).toBeVisible();
    await card.getByRole("link", { name: "Details, E2E Format" }).click();
    await expect(page).toHaveURL(new RegExp(`${DETAILS}$`));

    const main = page.locator("main:visible");
    await main.getByLabel(/Currency code/).fill("EUR");
    await main.getByRole("button", { name: "Save currency" }).click();
    await expect(
      main.getByRole("status").filter({ hasText: "Currency changed to EUR." }),
    ).toBeVisible();

    // A guest sees it on the public menu: display fields unchanged, symbol now the ISO code.
    const guest = await browser.newContext({ baseURL });
    const pub = await guest.newPage();
    await pub.goto(`/r/${FORMAT_SLUG}/menu`);
    await expect(
      pub.getByRole("listitem").filter({ hasText: "Tasting menu for the table" }),
    ).toContainText(/1\.234,50\s*EUR/);
    expect(priceCurrencies(await jsonLd(pub))).toContain("EUR");
    expect(priceCurrencies(await jsonLd(pub))).not.toContain("RON");

    await pub.goto(`/r/${FORMAT_SLUG}/menu/${ITEM}`);
    await expect(pub.locator("main")).toContainText(/1\.234,50\s*EUR/);
    // Another restaurant keeps its own currency.
    await pub.goto("/r/bistro/menu");
    await expect(pub.getByRole("listitem").filter({ hasText: "Ciorbă de burtă" })).toContainText(
      /28,00\s*lei/,
    );
    await guest.close();
    expect(await formatCurrencies()).toEqual({ tenant: "EUR", items: ["EUR", "EUR"] });

    // The order closed before the change keeps its own currency.
    const staff = await browser.newContext({ baseURL });
    const pos = await staff.newPage();
    await emailLogin(pos, FORMAT_SLUG, OWNER_EMAIL, "path", /\/r\/e2e-format\/(pos|manage)/);
    await pos.goto(`/r/${FORMAT_SLUG}/pos/orders?tab=closed`);
    const closed = pos.getByTestId("closed-order");
    await expect(closed).toHaveCount(1);
    await expect(closed).toContainText(/1\.234,50\s*RON/);
    await expect(closed).not.toContainText("EUR");
    await staff.close();
  });
});
