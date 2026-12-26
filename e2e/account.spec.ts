import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { emailLogin, demoLogin, PASSWORD } from "./helpers";
import { ACCOUNT_SLUG, accountUser, restoreAccountUser } from "./support/accounts";
import { clearMailTo, confirmLinkOf, expectNoMailTo, waitForMailTo } from "./support/mailpit";

// Spec 010 AC 13, the 010a parts: profile, demo read-only, forgot password in a fresh browser context, theme.
// Each test owns a dedicated `.test` waiter of e2e-service (one per kind and per project, see
// e2e/support/accounts.ts) and puts it back before and after, so desktop and tablet never collide and no test
// depends on another. The reset test needs the email template of supabase/config.jsonc (a link to
// /auth/confirm): run against a Supabase started with the current config.

const ACCOUNT = `/r/${ACCOUNT_SLUG}/account`;
const NEW_PASSWORD = "Changed@456789!";

const status = (page: Page) => page.getByRole("status");
const html = (page: Page) => page.locator("html");

async function signInStaff(page: Page, email: string) {
  await emailLogin(page, ACCOUNT_SLUG, email, "path", new RegExp(`/r/${ACCOUNT_SLUG}/pos`));
}

test.describe("profile", () => {
  test("a waiter changes the display name and the header shows it", async ({ page }, info) => {
    const user = accountUser("profile", info);
    await restoreAccountUser(user);
    try {
      await signInStaff(page, user.email);
      await expect(
        page.getByRole("link", { name: `My account (${user.seededName})` }),
      ).toBeVisible();
      // The user chip leads to the account page.
      await page.getByRole("link", { name: `My account (${user.seededName})` }).click();
      await expect(page).toHaveURL(new RegExp(`${ACCOUNT}$`));
      await expect(page.locator("#account-email")).toHaveValue(user.email);
      await expect(page.locator("#account-email")).toHaveAttribute("readonly", "");

      const renamed = `Renamed ${info.project.name}`;
      await page.locator("#display-name").fill(renamed);
      await page.getByRole("button", { name: "Save name" }).click();
      await expect(status(page).filter({ hasText: "Done:" }).first()).toBeVisible();

      await page.goto(`/r/${ACCOUNT_SLUG}/pos`);
      await expect(page.getByRole("link", { name: `My account (${renamed})` })).toBeVisible();
    } finally {
      await restoreAccountUser(user);
    }
  });

  test("a wrong current password is refused", async ({ page, browser, baseURL }, info) => {
    const user = accountUser("password", info);
    await restoreAccountUser(user);
    await signInStaff(page, user.email);
    await page.goto(ACCOUNT);
    await page.locator("#current-password").fill("Wrong@1234567!");
    await page.locator("#new-password").fill(NEW_PASSWORD);
    await page.locator("#confirm-password").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Error: Incorrect email or password." }),
    ).toBeVisible();

    // Nothing changed: the old password still signs in, in a fresh session.
    const fresh = await browser.newContext({ baseURL });
    try {
      const p = await fresh.newPage();
      await p.goto(`/r/${ACCOUNT_SLUG}/login`);
      await p.getByLabel("Email").fill(user.email);
      await p.getByLabel("Password").fill(PASSWORD);
      await p.getByRole("button", { name: "Sign in", exact: true }).click();
      await p.waitForURL(new RegExp(`/r/${ACCOUNT_SLUG}/pos`));
    } finally {
      await fresh.close();
    }
  });
});

test.describe("demo account", () => {
  test("display name and password are read-only, with notes", async ({ page }) => {
    await demoLogin(page, "bistro", "waiter");
    await page.goto("/r/bistro/account");
    await expect(page.locator("#display-name")).toBeDisabled();
    await expect(page.getByText("Demo accounts share one profile")).toBeVisible();
    for (const id of ["#current-password", "#new-password", "#confirm-password"]) {
      await expect(page.locator(id)).toBeDisabled();
    }
    await expect(page.getByText("Demo accounts share one password")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save name" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Change password" })).toHaveCount(0);
  });

  test("forgot password for a .demo email gives the neutral answer and sends nothing", async ({
    page,
  }, info) => {
    const demo = "waiter@bistro.demo";
    // Both projects clear this address: it never receives mail, so the clear cannot hide another test's message.
    // A real account, asked right after, proves the mailer works: its mail arrives, the demo one never does.
    const control = accountUser("control", info).email;
    await clearMailTo(demo);
    await clearMailTo(control);

    for (const email of [demo, control]) {
      await page.goto("/r/bistro/forgot-password");
      await page.locator("#forgot-email").fill(email);
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.getByText("If an account exists, we sent a link.")).toBeVisible();
    }
    await waitForMailTo(control);
    await expectNoMailTo(demo);
  });
});

test.describe("forgot password", () => {
  test("the emailed link works in a fresh browser: Continue, new password, signed in, sign in again", async ({
    page,
    browser,
    baseURL,
  }, info) => {
    const user = accountUser("reset", info);
    await restoreAccountUser(user);
    await clearMailTo(user.email);
    try {
      await page.goto(`/r/${ACCOUNT_SLUG}/forgot-password`);
      await page.locator("#forgot-email").fill(user.email);
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.getByText("If an account exists, we sent a link.")).toBeVisible();

      const link = await confirmLinkOf(await waitForMailTo(user.email), baseURL!);

      // A browser that has never seen the app: no cookies, no PKCE verifier.
      const fresh = await browser.newContext({ baseURL });
      try {
        const p = await fresh.newPage();
        await p.goto(link);
        // Opening the link uses nothing up: only the Continue button does.
        await p.getByRole("button", { name: "Continue" }).click();
        await p.waitForURL(/\/auth\/reset/);
        await p.locator("#reset-new-password").fill(NEW_PASSWORD);
        await p.locator("#reset-confirm-password").fill(NEW_PASSWORD);
        await p.getByRole("button", { name: "Save password" }).click();
        await p.waitForURL(new RegExp(`/r/${ACCOUNT_SLUG}/pos`));
        await expect(
          p.getByRole("link", { name: `My account (${user.seededName})` }),
        ).toBeVisible();

        // The link works once.
        const again = await browser.newContext({ baseURL });
        try {
          const q = await again.newPage();
          await q.goto(link);
          await q.getByRole("button", { name: "Continue" }).click();
          await expect(q.getByRole("heading", { name: "This link has expired" })).toBeVisible();
        } finally {
          await again.close();
        }
      } finally {
        await fresh.close();
      }

      // Sign in with the new password; the old one no longer works.
      const login = await browser.newContext({ baseURL });
      try {
        const p = await login.newPage();
        await p.goto(`/r/${ACCOUNT_SLUG}/login`);
        await p.getByLabel("Email").fill(user.email);
        await p.getByLabel("Password").fill(PASSWORD);
        await p.getByRole("button", { name: "Sign in", exact: true }).click();
        await expect(p.getByText("Incorrect email or password.")).toBeVisible();
        await p.getByLabel("Password").fill(NEW_PASSWORD);
        await p.getByRole("button", { name: "Sign in", exact: true }).click();
        await p.waitForURL(new RegExp(`/r/${ACCOUNT_SLUG}/pos`));
      } finally {
        await login.close();
      }
    } finally {
      await restoreAccountUser(user);
    }
  });
});

test.describe("theme", () => {
  test("the theme setting switches data-theme and is kept", async ({ page }, info) => {
    const user = accountUser("theme", info);
    await restoreAccountUser(user);
    try {
      await signInStaff(page, user.email);
      await page.goto(ACCOUNT);
      await page.getByRole("radio", { name: /Dark/ }).check();
      await page.getByRole("button", { name: "Save theme" }).click();
      await expect(status(page).filter({ hasText: "Done:" }).first()).toBeVisible();
      await expect(html(page)).toHaveAttribute("data-theme", "dark");

      // Kept on the server: another page and a reload still dark.
      await page.goto(`/r/${ACCOUNT_SLUG}/pos`);
      await expect(html(page)).toHaveAttribute("data-theme", "dark");

      await page.goto(ACCOUNT);
      await page.getByRole("radio", { name: /Light/ }).check();
      await page.getByRole("button", { name: "Save theme" }).click();
      await expect(html(page)).toHaveAttribute("data-theme", "light");
    } finally {
      await restoreAccountUser(user);
    }
  });

  test("a demo account's theme is a browser choice, with a note", async ({ page }) => {
    await demoLogin(page, "bistro", "waiter");
    await page.goto("/r/bistro/account");
    await expect(page.getByText("Demo accounts don't save settings")).toBeVisible();
    await page.getByRole("radio", { name: /Dark/ }).check();
    await page.getByRole("button", { name: "Save theme" }).click();
    await expect(html(page)).toHaveAttribute("data-theme", "dark");
  });
});

test.describe("signed out", () => {
  test("the account page redirects to the login", async ({ page }) => {
    await page.goto(ACCOUNT);
    await expect(page).toHaveURL(new RegExp(`/r/${ACCOUNT_SLUG}/login\\?next=%2Faccount$`));
  });

  test("a member of another restaurant cannot open this account page", async ({ page }) => {
    await emailLogin(page, "e2e-menu", "waiter@e2e-menu.test", "path", /\/r\/e2e-menu\/pos/);
    await page.goto(ACCOUNT);
    await expect(page.getByRole("heading", { name: "My account" })).toHaveCount(0);
    await expect(page.locator("#display-name")).toHaveCount(0);
  });
});
