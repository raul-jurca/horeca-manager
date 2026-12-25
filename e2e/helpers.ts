import { expect, type Page } from "@playwright/test";

export const PORT = process.env.E2E_PORT ?? "3000";
export const PASSWORD = "Password@123!";
/** The demo tenant (is_demo): the only one with one-click logins. */
const DEMO_SLUG = "bistro" as const;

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
  slug: typeof DEMO_SLUG,
  role: "manager" | "waiter" | "kitchen" | "host",
  where: "path" | "subdomain" = "path",
) {
  await page.goto(where === "path" ? `/r/${slug}/login` : `${subdomain(slug)}/login`);
  await page.getByRole("button", { name: `Log in as ${role}` }).click();
  // Wait for the redirect so the session cookie is set before the caller navigates on.
  await page.waitForURL(role === "manager" ? /\/manage$/ : /\/pos$/);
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
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  if (landing) await page.waitForURL(landing);
}

/** Navigate and assert the HTTP status of the main document. */
export async function expectStatus(page: Page, url: string, status: number) {
  const response = await page.goto(url);
  expect(response?.status()).toBe(status);
}
