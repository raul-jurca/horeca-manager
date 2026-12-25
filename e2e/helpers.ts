import { expect, type Page } from "@playwright/test";

export const PORT = process.env.E2E_PORT ?? "3000";
export const PASSWORD = "Password@123!";
/** The demo tenant (is_demo): the only one with one-click logins. */
const DEMO_SLUG = "bistro";

/** Origin of a tenant's subdomain, e.g. http://bistro.localhost:3000 (Chromium resolves *.localhost). */
export const subdomain = (slug: string) => `http://${slug}.localhost:${PORT}`;
/** Origin of the platform root, e.g. http://localhost:3000. */
export const root = `http://localhost:${PORT}`;

/**
 * Demo one-click login from a tenant login page. `base` is "" for the base URL
 * (path form: /r/<slug>/login) or an absolute subdomain origin (/login).
 */
export async function demoLogin(
  page: Page,
  slug: string,
  role: "manager" | "waiter",
  where: "path" | "subdomain" = "path",
) {
  if (slug !== DEMO_SLUG) {
    // Only the demo tenant has one-click logins (spec 013). Other tenants sign in with email and password.
    // TODO(P6, #71): move these tests to emailLogin and drop this branch.
    await emailLogin(page, slug, `${role}@${slug}.demo`, where);
  } else {
    await page.goto(where === "path" ? `/r/${slug}/login` : `${subdomain(slug)}/login`);
    await page.getByRole("button", { name: `Log in as ${role}` }).click();
  }
  // Wait for the redirect so the session cookie is set before the caller navigates on.
  await page.waitForURL(role === "manager" ? /\/manage$/ : /\/pos$/);
}

/** Email + password form login. */
export async function emailLogin(
  page: Page,
  slug: string,
  email: string,
  where: "path" | "subdomain" = "path",
) {
  await page.goto(where === "path" ? `/r/${slug}/login` : `${subdomain(slug)}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Navigate and assert the HTTP status of the main document. */
export async function expectStatus(page: Page, url: string, status: number) {
  const response = await page.goto(url);
  expect(response?.status()).toBe(status);
}
