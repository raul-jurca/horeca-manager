import { expect, type Page } from "@playwright/test";

export const PORT = process.env.E2E_PORT ?? "3000";
export const MANAGE_UNLOCK_TITLE = "To enter Admin, type your password";
/**
 * Where a manager's login lands: `/manage`, then the password form. After the login action's redirect the address
 * bar can read either `/manage` (the form is already on screen) or `/manage/unlock`, so accept both.
 */
export const MANAGE_LANDING = /\/manage(\/unlock)?(\?|$)/;
export const PASSWORD = "Password@123!";
/** The demo tenant (is_demo): the only one with one-click logins. */
type DemoSlug = "bistro";

/** Origin of a tenant's subdomain, e.g. http://bistro.localhost:3000 (Chromium resolves *.localhost). */
export const subdomain = (slug: string) => `http://${slug}.localhost:${PORT}`;
/** Origin of the platform root, e.g. http://localhost:3000. */
export const root = `http://localhost:${PORT}`;

/**
 * Demo one-click login from the DEMO tenant's login page (the only tenant with one-click buttons).
 * `where` is "path" (/r/<slug>/login on the base URL) or "subdomain" (/login on the tenant's origin).
 * Every other tenant signs in with `emailLogin`.
 */
export async function demoLogin(
  page: Page,
  slug: DemoSlug,
  role: "manager" | "waiter",
  where: "path" | "subdomain" = "path",
) {
  await page.goto(where === "path" ? `/r/${slug}/login` : `${subdomain(slug)}/login`);
  await page.getByRole("button", { name: `Log in as ${role}` }).click();
  // Wait for the redirect so the session cookie is set before the caller navigates on.
  if (role === "manager") {
    // A manager lands on /manage, which shows the password form (spec 006 AC 2). After the login action's redirect
    // the address bar can still read /manage while the form is on screen, so wait for the form, not the URL.
    await page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE }).waitFor();
  } else {
    await page.waitForURL(/\/pos$/);
  }
}

/**
 * Email + password form login, for any tenant. Pass `landing` to wait for the redirect (so the
 * session cookie is set before the caller navigates on); leave it out when the login is expected to fail.
 */
export async function emailLogin(
  page: Page,
  slug: string,
  email: string,
  where: "path" | "subdomain" = "path",
  landing?: RegExp,
) {
  await page.goto(where === "path" ? `/r/${slug}/login` : `${subdomain(slug)}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  if (landing) await page.waitForURL(landing);
}

/** Navigate and assert the HTTP status of the main document. */
export async function expectStatus(page: Page, url: string, status: number) {
  const response = await page.goto(url);
  expect(response?.status()).toBe(status);
}

/**
 * Pass the `/manage` password gate (spec 006 AC 2): a signed-in owner or manager without a manage token
 * is on `/manage/unlock`. Types the account's password (every seeded account uses `PASSWORD`) and waits for
 * the redirect to the page that asked for it. Call it right after the login, or after `page.goto` of a
 * `/manage` URL. Pass `to` to assert where it lands (default: anywhere but the form).
 */
export async function unlockManage(page: Page, to?: RegExp | string, password = PASSWORD) {
  await page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE }).waitFor();
  await page.getByLabel(/^Password for /).fill(password);
  await page.getByRole("button", { name: "Unlock" }).click();
  // The shell's "Close now" is the proof the token was issued. The URL alone is not: the address bar can read
  // /manage while the form is still on screen.
  await page.getByRole("button", { name: "Close now" }).waitFor();
  if (to) await page.waitForURL(to);
}
