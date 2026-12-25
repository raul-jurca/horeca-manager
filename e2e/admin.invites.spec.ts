import { expect, test, type Browser, type Page } from "@playwright/test";
import { PASSWORD, emailLogin } from "./helpers";
import { ADMIN_EMAIL, OWNER_EMAIL, adminSignIn } from "./admin-support";
import { signedIn, localSupabaseUrl } from "./pos-support";
import { clearMailTo, mailTo, waitForMailTo } from "./support/mailpit";
import {
  Cleanup,
  createConfirmedUser,
  createRestaurant,
  inviteIdOf,
  openMailLink,
  sendInvite,
  serviceDb,
  storeInvite,
  uniqueId,
} from "./support/invites";

// Spec 010 AC 9 to 13, 010b: the invite from the admin's Send to the owner's first page. Every test file of the
// `admin` project runs concurrently with the others, so everything here is unique to the run: `run-<id>` slugs
// (the only ones e2e_drop_tenant accepts) and `invitee-<id>@e2e.test` emails, removed in afterAll.
//
// The email-link steps read the NEW templates (supabase/templates/*.html): a link to /auth/confirm?token_hash=...
// A Supabase Auth started before that config (old templates with /auth/v1/verify links) cannot run them.

// Subjects as configured in supabase/config.jsonc (auth.email.template.*).
const SUBJECT_NEW = "You are invited";
const SUBJECT_EXISTING = "Your sign-in link";
const REFUSED = "This invite can't be used";

async function adminPage(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await adminSignIn(page);
  return { context, page };
}

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

test.describe("a new owner accepts an invite", () => {
  test.describe.configure({ mode: "serial" });

  const id = uniqueId();
  const slug = `run-${id}`;
  const name = `Run ${id}`;
  const email = `invitee-${id}@e2e.test`;
  const cleanup = new Cleanup();
  cleanup.slugs.push(slug);
  cleanup.emails.push(email);

  let admin: Page;
  let closeAdmin: () => Promise<void>;
  let detailsUrl = "";
  let inviteId = "";

  test.beforeAll(async ({ browser, baseURL }) => {
    const a = await adminPage(browser, baseURL);
    admin = a.page;
    closeAdmin = () => a.context.close();
    await clearMailTo(email);
  });
  test.afterAll(async () => {
    try {
      await closeAdmin?.();
    } finally {
      await cleanup.run();
      await clearMailTo(email);
    }
  });

  test("Send mails the invite: success text with the expiry, subject 'You are invited'", async () => {
    detailsUrl = await createRestaurant(admin, name, slug);
    await storeInvite(admin, detailsUrl, email);
    await sendInvite(admin, email);
    const list = admin.locator("main:visible").getByRole("list", { name: "Invites" });
    await expect(list).toContainText(/Open, expires /);
    await expect(admin.getByRole("button", { name: `Resend invite to ${email}` })).toBeVisible();
    expect((await waitForMailTo(email)).Subject).toBe(SUBJECT_NEW);
    inviteId = await inviteIdOf(slug, email);
  });

  test("someone signed in as another account is refused, with a way to sign out", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ baseURL });
    try {
      const page = await context.newPage();
      await emailLogin(page, "e2e-format", OWNER_EMAIL, "path", /\/r\/e2e-format\/(pos|manage)/);
      await page.goto(`/invite/${inviteId}`);
      await expect(heading(page)).toHaveText(REFUSED);
      await expect(page.getByText(`You are signed in as ${OWNER_EMAIL}.`)).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Display name" })).toHaveCount(0);
      // Nothing was granted: the same page, no accept button, and the restaurant has no owner.
      await expect(page.getByRole("button", { name: "Accept invitation" })).toHaveCount(0);
      await page.getByRole("button", { name: "Sign out and try another account" }).click();
      await expect(page).toHaveURL(new RegExp(`/invite/${inviteId}$`));
      await expect(heading(page)).toHaveText("Sign in to accept this invitation");
    } finally {
      await context.close();
    }
  });

  test("Resend sends a second mail and keeps the invite open", async () => {
    await admin.goto(detailsUrl);
    await clearMailTo(email);
    await sendInvite(admin, email, "Resend");
    expect((await waitForMailTo(email)).Subject).toBe(SUBJECT_NEW);
  });

  test("the link in a fresh browser: Continue, password and name, Accept, owner of the new restaurant", async ({
    browser,
    baseURL,
  }) => {
    const message = (await mailTo(email))[0]!;
    const { context, page } = await openMailLink(browser, baseURL!, message);
    try {
      // Opening the link uses nothing up: only Continue does.
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page).toHaveURL(new RegExp(`/invite/${inviteId}$`));
      await expect(heading(page)).toHaveText(`Join ${name}`);

      await page.locator("#invite-new-password").fill(PASSWORD);
      await page.locator("#invite-confirm-password").fill(PASSWORD);
      await expect(page.locator("#invite-display-name")).toHaveValue("Owner");
      await page.locator("#invite-display-name").fill("Ana Owner");
      await page.getByRole("button", { name: "Accept invitation" }).click();
      await expect(page).toHaveURL(new RegExp(`/r/${slug}/manage`));

      // The invite is used up: the same address now says so, signed in or not.
      await page.goto(`/invite/${inviteId}`);
      await expect(heading(page)).toHaveText(REFUSED);

      // The new password works: sign in again from nothing.
      const again = await browser.newContext({ baseURL });
      try {
        const p = await again.newPage();
        await emailLogin(p, slug, email, "path", new RegExp(`/r/${slug}/(pos|manage)`));
      } finally {
        await again.close();
      }
    } finally {
      await context.close();
    }
  });

  test("the admin's list and the invite show the restaurant has an owner", async () => {
    await admin.goto(`/admin?q=${encodeURIComponent(slug)}`);
    const card = admin.locator("main:visible").getByRole("article").filter({ hasText: name });
    await expect(card).toContainText("Has owner");
    await admin.goto(detailsUrl);
    await expect(
      admin.locator("main:visible").getByRole("list", { name: "Invites" }),
    ).toContainText("Accepted");
  });

  test("a stranger opening the invite address signed out is told to sign in, and learns nothing", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ baseURL });
    try {
      const page = await context.newPage();
      await page.goto(`/invite/${inviteId}`);
      await expect(heading(page)).toHaveText("Sign in to accept this invitation");
      await expect(page.getByText(name)).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});

test.describe("an existing user accepts an invite", () => {
  test.describe.configure({ mode: "serial" });

  const id = uniqueId();
  const slugA = `run-${id}a`;
  const slugB = `run-${id}b`;
  const nameA = `Run ${id} A`;
  const nameB = `Run ${id} B`;
  const email = `invitee-${id}@e2e.test`;
  const cleanup = new Cleanup();
  cleanup.slugs.push(slugA, slugB);
  cleanup.emails.push(email);

  let admin: Page;
  let closeAdmin: () => Promise<void>;
  let urlA = "";
  let urlB = "";
  let inviteA = "";
  let inviteB = "";
  /** The invitee's browser, signed in after the first accept and reused for the account-page accept. */
  let invitee: Page;
  let closeInvitee: () => Promise<void>;

  test.beforeAll(async ({ browser, baseURL }) => {
    const a = await adminPage(browser, baseURL);
    admin = a.page;
    closeAdmin = () => a.context.close();
    await createConfirmedUser(email, PASSWORD);
    await clearMailTo(email);
  });
  test.afterAll(async () => {
    await closeInvitee?.();
    try {
      await closeAdmin?.();
    } finally {
      await cleanup.run();
      await clearMailTo(email);
    }
  });

  test("Send to a registered email mails a sign-in link ('Your sign-in link')", async () => {
    urlA = await createRestaurant(admin, nameA, slugA);
    await storeInvite(admin, urlA, email);
    await sendInvite(admin, email);
    expect((await waitForMailTo(email)).Subject).toBe(SUBJECT_EXISTING);
    inviteA = await inviteIdOf(slugA, email);
  });

  test("the link in a fresh browser: Continue, no password fields, Accept, owner", async ({
    browser,
    baseURL,
  }) => {
    const { context, page } = await openMailLink(browser, baseURL!, (await mailTo(email))[0]!);
    invitee = page;
    closeInvitee = () => context.close();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(new RegExp(`/invite/${inviteA}$`));
    await expect(heading(page)).toHaveText(`Join ${nameA}`);
    await expect(page.locator("#invite-new-password")).toHaveCount(0);
    await expect(page.locator("#invite-confirm-password")).toHaveCount(0);
    await page.locator("#invite-display-name").fill("Existing Owner");
    await page.getByRole("button", { name: "Accept invitation" }).click();
    await expect(page).toHaveURL(new RegExp(`/r/${slugA}/manage`));
  });

  test("a second invite, sent later, is accepted from the account page of the signed-in user", async () => {
    urlB = await createRestaurant(admin, nameB, slugB);
    await storeInvite(admin, urlB, email);
    await sendInvite(admin, email);
    inviteB = await inviteIdOf(slugB, email);

    await invitee.goto(`/r/${slugA}/account`);
    const invites = invitee.getByRole("list", { name: "Invitations" });
    await expect(invites).toContainText(nameB);
    await expect(invites).not.toContainText(nameA);
    await invitee
      .getByRole("link", { name: `Review and accept the invitation to ${nameB}` })
      .click();
    await expect(invitee).toHaveURL(new RegExp(`/invite/${inviteB}$`));
    await expect(invitee.locator("#invite-new-password")).toHaveCount(0);
    await invitee.getByRole("button", { name: "Accept invitation" }).click();
    await expect(invitee).toHaveURL(new RegExp(`/r/${slugB}/manage`));

    // One account, two restaurants: both have an owner now.
    for (const [s, n] of [
      [slugA, nameA],
      [slugB, nameB],
    ] as const) {
      await admin.goto(`/admin?q=${encodeURIComponent(s)}`);
      await expect(
        admin.locator("main:visible").getByRole("article").filter({ hasText: n }),
      ).toContainText("Has owner");
    }
  });
});

test.describe("an invite id that is not the caller's", () => {
  test("a made-up id and a malformed id both get the refusal page", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ baseURL });
    try {
      const page = await context.newPage();
      await emailLogin(page, "e2e-format", OWNER_EMAIL, "path", /\/r\/e2e-format\/(pos|manage)/);
      for (const bad of ["00000000-0000-4000-8000-000000000000", "not-a-uuid"]) {
        await page.goto(`/invite/${bad}`);
        await expect(heading(page)).toHaveText(REFUSED);
      }
    } finally {
      await context.close();
    }
  });
});

test.describe("the admin functions are not reachable with the admin's browser session", () => {
  test("rpc/admin_list_tenants with the admin's own access token is refused (42501); the service role is not", async () => {
    const admin = await signedIn(ADMIN_EMAIL);
    const session = (await admin.auth.getSession()).data.session!;
    const base = `${localSupabaseUrl()}/rest/v1/rpc`;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const body = JSON.stringify({ p_admin_user_id: session.user.id });
    const headers = { "content-type": "application/json" };

    // Refused by the grant (42501), not by a missing function: the control call below uses the same arguments.
    const res = await fetch(`${base}/admin_list_tenants`, {
      method: "POST",
      headers: { ...headers, apikey: anon, authorization: `Bearer ${session.access_token}` },
      body,
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code?: string }).code).toBe("42501");
    // Not even the anon key reaches it.
    const bare = await fetch(`${base}/admin_list_tenants`, {
      method: "POST",
      headers: { ...headers, apikey: anon, authorization: `Bearer ${anon}` },
      body,
    });
    expect(bare.status).toBe(401);
    expect(((await bare.json()) as { code?: string }).code).toBe("42501");

    // Control: the same call and arguments succeed with the service role, so the refusal is the grant, not the arguments.
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    const ok = await fetch(`${base}/admin_list_tenants`, {
      method: "POST",
      headers: { ...headers, apikey: key, authorization: `Bearer ${key}` },
      body,
    });
    expect(ok.status).toBe(200);
    // And a service-role client agrees with PostgREST.
    expect(
      (await serviceDb().rpc("admin_list_tenants", { p_admin_user_id: session.user.id })).error,
    ).toBeNull();
  });
});
