import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, type Browser, type BrowserContext } from "@playwright/test";
import { test } from "./support/test";
import { PASSWORD } from "./helpers";
import { localSupabaseUrl } from "./pos-support";
import {
  NAME,
  SLUG,
  bookAsGuest,
  bookingByName,
  cleanupReservations,
  firstFreeSlot,
  guestEmail,
  guestPhone,
  linkTitle,
} from "./reservations-support";
import { RATE_LIMIT_SPEC_EMAIL_PREFIX, takeAttempts } from "./support/rate-limits";

// Spec 007 AC 10 and 11, from the browser. The numbers are written out here on purpose (the app reads them from
// `RATE_LIMITS`), so a change to the table fails a test. Every context of this file sends an address of its own from
// 203.0.113.0/24 (TEST-NET-3, RFC 5737), so nothing here shares a bucket with another test, and the counters are
// keyed under this run's `RATE_LIMIT_SECRET`, so a parallel run on the same database cannot collide either.
// It runs in the `reservations` projects (one worker, one at a time): it books on the Barul Vechi fixture.

const MESSAGE = /Too many attempts\. Try again in \d+ minutes?\./;
const ACCOUNT_SLUG = "e2e-service";

const testIp = () => `203.0.113.${1 + Math.floor(Math.random() * 254)}`;
const fromIp = (browser: Browser, ip: string): Promise<BrowserContext> =>
  browser.newContext({ extraHTTPHeaders: { "x-real-ip": ip } });
const unique = () => randomBytes(4).toString("hex");

test.beforeAll(async () => {
  await cleanupReservations();
});
test.afterEach(async () => {
  await cleanupReservations();
});

test.describe("booking (10 per hour per restaurant and IP)", () => {
  test("the 11th booking from one IP shows the message, and another IP still books", async ({
    browser,
  }) => {
    const ip = testIp();
    const run = unique();
    // Nine attempts are already counted for this IP and restaurant; the 10th is a real booking.
    await takeAttempts("booking.ip-tenant", `${ip}|${SLUG}`, 9, { limit: 10, windowSeconds: 3600 });

    const guest = await fromIp(browser, ip);
    const page = await guest.newPage();
    const tenth = `${NAME} RL ${run} tenth`;
    await bookAsGuest(page, SLUG, await firstFreeSlot(SLUG, 2, 2), 2, {
      name: tenth,
      phone: guestPhone().typed,
      email: guestEmail("rl"),
    });
    await expect(page).toHaveURL(new RegExp(`/r/${SLUG}/book/[0-9a-f]{32}$`));
    await expect(linkTitle(page)).toHaveText(/Your booking is (confirmed|requested)/);

    const eleventh = `${NAME} RL ${run} eleventh`;
    await bookAsGuest(page, SLUG, await firstFreeSlot(SLUG, 2, 3), 2, {
      name: eleventh,
      phone: guestPhone().typed,
      email: guestEmail("rl"),
    });
    await expect(page.getByRole("alert").filter({ hasText: MESSAGE })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/r/${SLUG}/book$`));
    expect(await bookingByName(eleventh)).toBeNull();
    await guest.close();

    // The limit is per client: another address books at once.
    const other = await fromIp(browser, testIp());
    const otherPage = await other.newPage();
    const name = `${NAME} RL ${run} other`;
    await bookAsGuest(otherPage, SLUG, await firstFreeSlot(SLUG, 2, 4), 2, {
      name,
      phone: guestPhone().typed,
      email: guestEmail("rl"),
    });
    await expect(otherPage).toHaveURL(new RegExp(`/r/${SLUG}/book/[0-9a-f]{32}$`));
    expect((await bookingByName(name))?.status).toBeTruthy();
    await other.close();
  });
});

test.describe("tenant sign-in (10 per 15 minutes per email)", () => {
  test("the 11th sign-in for one email is refused, even with the right password", async ({
    browser,
  }) => {
    const email = `${RATE_LIMIT_SPEC_EMAIL_PREFIX}${unique()}@${ACCOUNT_SLUG}.test`;
    const db = createClient(localSupabaseUrl(), process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const made = await db.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
    });
    if (made.error) throw new Error(`create user: ${made.error.message}`);
    try {
      const context = await fromIp(browser, testIp());
      const page = await context.newPage();
      const signIn = async (password: string) => {
        await page.goto(`/r/${ACCOUNT_SLUG}/login`);
        await page.getByLabel("Email").fill(email);
        await page.getByLabel(/^Password/).fill(password);
        await page.getByRole("button", { name: "Sign in", exact: true }).click();
      };

      // Attempt 1 is allowed and answered as a wrong password. Nine more are counted: ten used.
      await signIn("not-the-password");
      await expect(
        page.getByRole("alert").filter({ hasText: "Incorrect email or password." }),
      ).toBeVisible();
      await takeAttempts("signin.email", email, 9, { limit: 10, windowSeconds: 900 });

      // The 11th carries the right password and is refused anyway: nothing was checked.
      await signIn(PASSWORD);
      await expect(page.getByRole("alert").filter({ hasText: MESSAGE })).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/r/${ACCOUNT_SLUG}/login`));
      await expect(page.getByRole("alert").filter({ hasText: "not staff" })).toHaveCount(0);
      await context.close();
    } finally {
      await db.auth.admin.deleteUser(made.data.user.id);
    }
  });
});

test.describe("forgot password (5 per hour per IP, 3 per hour per email)", () => {
  const request = async (page: import("@playwright/test").Page, email: string) => {
    await page.goto(`/r/${ACCOUNT_SLUG}/forgot-password`);
    await page.locator("#forgot-email").fill(email);
    await page.getByRole("button", { name: "Send reset link" }).click();
  };
  const neutral = /If an account exists, we sent a link/;

  test("the 6th request from one IP is refused, whatever the address", async ({ browser }) => {
    const context = await fromIp(browser, testIp());
    const page = await context.newPage();
    for (let i = 0; i < 5; i++) {
      await request(page, `${RATE_LIMIT_SPEC_EMAIL_PREFIX}ip-${unique()}@example.test`);
      await expect(page.getByText(neutral)).toBeVisible();
    }
    await request(page, `${RATE_LIMIT_SPEC_EMAIL_PREFIX}ip-${unique()}@example.test`);
    await expect(page.getByRole("alert").filter({ hasText: MESSAGE })).toBeVisible();
    await expect(page.getByText(neutral)).toHaveCount(0);
    await context.close();
  });

  test("the 4th request for one email is refused, even from a fresh IP", async ({ browser }) => {
    const email = `${RATE_LIMIT_SPEC_EMAIL_PREFIX}mail-${unique()}@example.test`;
    const first = await fromIp(browser, testIp());
    const page = await first.newPage();
    await request(page, email);
    // The first request of a run can be slow: the action and its first database call are cold.
    await expect(page.getByText(neutral)).toBeVisible({ timeout: 15_000 });
    await first.close();
    await takeAttempts("forgot-password.email", email, 2, { limit: 3, windowSeconds: 3600 });

    const fresh = await fromIp(browser, testIp());
    const freshPage = await fresh.newPage();
    await request(freshPage, email);
    await expect(freshPage.getByRole("alert").filter({ hasText: MESSAGE })).toBeVisible();
    await fresh.close();
  });
});
