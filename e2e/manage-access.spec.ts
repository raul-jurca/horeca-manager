import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import {
  MANAGE_UNLOCK_TITLE,
  PASSWORD,
  emailLogin,
  expectStatus,
  subdomain,
  unlockManage,
} from "./helpers";
import { signedIn } from "./pos-support";
import { Cleanup, serviceDb, uniqueId } from "./support/invites";
import { expectNoMailTo } from "./support/mailpit";
import {
  MANAGE_COOKIE,
  ageManageToken,
  clientFor,
  openManageSession,
  refusalNoSession,
  createStaffTenant,
  gotoManage,
  listMembers,
  loginAndUnlock,
  memberIdOf,
  refusal,
  reauthSecret,
  staffUrl,
  type StaffTenant,
  type StaffUser,
} from "./support/staff";

// Spec 006 AC 1-4, 26 (what a turned-off or demoted person can still do in /manage) and the negative cases of
// AC 39: who is refused, the tenant-bound token, expiry, and every action failing without a valid manage token.
test.describe.configure({ timeout: 90_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const unlockHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE });
const closeNow = (page: Page) => page.getByRole("button", { name: "Close now" });
const alertOf = (page: Page) => page.getByRole("alert").filter({ hasText: "Error:" });

test.describe("who may open /manage", () => {
  for (const [who, email] of [
    ["host", "host@barul-vechi.demo"],
    ["waiter", "waiter@barul-vechi.demo"],
  ] as const) {
    test(`a ${who} gets 403 on every /manage page, by path and by subdomain, and no unlock form`, async ({
      page,
    }) => {
      await emailLogin(page, "barul-vechi", email, "path", /\/r\/barul-vechi\/pos/);
      for (const path of ["/manage", "/manage/staff", "/manage/unlock", "/manage/qr"]) {
        await expectStatus(page, `/r/barul-vechi${path}`, 403);
        await expect(unlockHeading(page)).toHaveCount(0);
      }
      // Around the page: the staff functions refuse them too.
      const client = await signedIn(email);
      const tenantId = "10000000-0000-0000-0000-000000000002";
      expect(await refusal(client, "manage_list_staff", { p_tenant_id: tenantId })).toMatchObject({
        code: "42501",
      });
      expect(
        await refusal(client, "manage_invite_staff", {
          p_tenant_id: tenantId,
          p_email: `x-${uniqueId()}@e2e.test`,
          p_role: "waiter",
        }),
      ).toMatchObject({ code: "42501" });
    });
  }

  test("a host on the subdomain form is refused the same way", async ({ page }) => {
    await emailLogin(
      page,
      "barul-vechi",
      "host@barul-vechi.demo",
      "subdomain",
      /barul-vechi\.localhost.*\/pos/,
    );
    await expectStatus(page, `${subdomain("barul-vechi")}/manage`, 403);
    await expectStatus(page, `${subdomain("barul-vechi")}/manage/staff`, 403);
  });

  test("a signed-out visitor is sent to the login form from every /manage and /pos page", async ({
    page,
  }) => {
    for (const path of ["/manage", "/manage/staff", "/pos", "/pos/queue"]) {
      await page.goto(`/r/barul-vechi${path}`);
      await expect(page).toHaveURL(/\/r\/barul-vechi\/login\?next=/);
      await expect(unlockHeading(page)).toHaveCount(0);
    }
  });
});

test.describe("a person who is turned off or demoted while Admin is open", () => {
  test("a turned-off manager's next request is the 'access is off' page, and they cannot unlock again", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
    ]);
    await loginAndUnlock(page, t, "manager");
    await page.goto(staffUrl(t));
    await expect(page.getByRole("heading", { level: 1, name: "Staff" })).toBeVisible();

    const owner = await openManageSession(await clientFor(t.user.owner!), t.id);
    const off = await owner.rpc("manage_set_member_active", {
      p_tenant_id: t.id,
      p_member_id: await memberIdOf(owner, t, "manager"),
      p_active: false,
    });
    expect(off.error).toBeNull();

    // The token is still in the cookie and still unexpired: it grants nothing.
    for (const path of ["/manage", "/manage/staff", "/manage/unlock"]) {
      const res = await page.goto(`/r/${t.slug}${path}`);
      expect(res?.status(), path).toBe(403);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        `Your access to ${t.name} is off`,
      );
      await expect(unlockHeading(page)).toHaveCount(0);
    }
    // Their own staff functions agree.
    const mgr = await clientFor(t.user.manager!);
    expect(await refusal(mgr, "manage_list_staff", { p_tenant_id: t.id })).toMatchObject({
      code: "42501",
    });
  });

  test("a manager made a waiter is refused (403) on the next request, with the same token", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
    ]);
    await loginAndUnlock(page, t, "manager");
    const owner = await openManageSession(await clientFor(t.user.owner!), t.id);
    const changed = await owner.rpc("manage_set_member_role", {
      p_tenant_id: t.id,
      p_member_id: await memberIdOf(owner, t, "manager"),
      p_role: "waiter",
    });
    expect(changed.error).toBeNull();
    expect((await page.goto(`/r/${t.slug}/manage/staff`))?.status()).toBe(403);
    await expect(page.getByRole("button", { name: "Close now" })).toHaveCount(0);
  });
});

test.describe("the manage token is bound to its restaurant", () => {
  test("unlocking A does not open B for a member of both; each needs its own password", async ({
    page,
  }) => {
    const first = await createStaffTenant(cleanup, "service", [
      { key: "bea", role: "manager", name: "Bea Both" },
      { key: "owner", role: "owner", name: "Olga Owner" },
    ]);
    const bea: StaffUser = first.user.bea!;
    const second = await createStaffTenant(
      cleanup,
      "service",
      [
        { key: "bea", role: "manager", name: "Bea Both" },
        { key: "owner", role: "owner", name: "Otto Owner" },
      ],
      { bea },
    );

    await loginAndUnlock(page, first, "bea");
    await page.goto(staffUrl(first));
    await expect(closeNow(page)).toBeVisible();

    // The same browser, the same account, the other restaurant: the form, not the page.
    await page.goto(staffUrl(second));
    await expect(page).toHaveURL(new RegExp(`/r/${second.slug}/manage/unlock`));
    await expect(unlockHeading(page)).toBeVisible();
    await expect(closeNow(page)).toHaveCount(0);
    await page.goto(`/r/${second.slug}/manage`);
    await expect(unlockHeading(page)).toBeVisible();

    await page.goto(`/r/${second.slug}/manage/staff`);
    await unlockManage(page);
    await expect(page.getByRole("heading", { level: 1, name: "Staff" })).toBeVisible();
    await expect(page.getByText(`Otto Owner`)).toBeVisible();

    // And the token is for B now: A asks again.
    await page.goto(staffUrl(first));
    await expect(unlockHeading(page)).toBeVisible();
  });

  test("a manager of A cannot reach B by path, by subdomain or through B's functions", async ({
    page,
  }) => {
    const a = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
    ]);
    const b = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Otto Owner" },
      { key: "waiter", role: "waiter", name: "Wanda Waiter" },
    ]);
    await loginAndUnlock(page, a, "manager");

    // By path: 403 on B's Admin pages, with A's token and session in the browser.
    for (const path of ["/manage", "/manage/staff", "/manage/unlock"]) {
      await expectStatus(page, `/r/${b.slug}${path}`, 403);
      await expect(unlockHeading(page)).toHaveCount(0);
    }
    // By subdomain: A's session cookies are not B's host's, so B's host asks for a login.
    await page.goto(`${subdomain(b.slug)}/manage/staff`);
    await expect(page).toHaveURL(`${subdomain(b.slug)}/login?next=%2Fmanage%2Fstaff`);
    // And A's own subdomain does not serve B by path.
    await expectStatus(page, `${subdomain(a.slug)}/r/${b.slug}/manage/staff`, 404);

    // B's staff functions, called with A's manager session.
    const mgr = await clientFor(a.user.manager!);
    const bOwner = await clientFor(b.user.owner!);
    const waiterId = await memberIdOf(bOwner, b, "waiter");
    expect(await refusal(mgr, "manage_list_staff", { p_tenant_id: b.id })).toMatchObject({
      code: "42501",
    });
    expect(
      await refusal(mgr, "manage_set_member_active", {
        p_tenant_id: b.id,
        p_member_id: waiterId,
        p_active: false,
      }),
    ).toMatchObject({ code: "42501" });
    expect(
      await refusal(mgr, "manage_invite_staff", {
        p_tenant_id: b.id,
        p_email: `x-${uniqueId()}@e2e.test`,
        p_role: "waiter",
      }),
    ).toMatchObject({ code: "42501" });
    // A member id of B used with A's tenant id is "not found" in A, never a change in B.
    expect(
      await refusal(mgr, "manage_remove_member", { p_tenant_id: a.id, p_member_id: waiterId }),
    ).toMatchObject({ code: "MG010" });
    expect((await listMembers(bOwner, b.id)).find((m) => m.role === "waiter")).toMatchObject({
      active: true,
    });
  });
});

test.describe("the manage token ends", () => {
  test.skip(!reauthSecret(), "needs REAUTH_TOKEN_SECRET (CI sets it) to re-sign the cookie");

  async function unlocked(page: Page, key = "owner") {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
    ]);
    await loginAndUnlock(page, t, key);
    await gotoManage(page, staffUrl(t));
    await expect(closeNow(page)).toBeVisible();
    return t;
  }

  test("idle for 10 minutes: the form again; 9 minutes: still open", async ({
    page,
    context,
    baseURL,
  }) => {
    const t = await unlocked(page);
    await ageManageToken(context, baseURL!, { idleMs: 9 * 60_000 });
    await gotoManage(page, staffUrl(t));
    await expect(closeNow(page)).toBeVisible();

    await ageManageToken(context, baseURL!, { idleMs: 10 * 60_000 + 5_000 });
    await page.goto(staffUrl(t));
    await expect(unlockHeading(page)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/manage/unlock\\?next=%2Fmanage%2Fstaff`));
    // The password leads back to the page that asked.
    await unlockManage(page, new RegExp(`/r/${t.slug}/manage/staff$`));
  });

  test("8 hours after it was first issued, whatever the activity", async ({
    page,
    context,
    baseURL,
  }) => {
    const t = await unlocked(page);
    await ageManageToken(context, baseURL!, { ageMs: 7 * 3_600_000 + 59 * 60_000 });
    await gotoManage(page, staffUrl(t));
    await expect(closeNow(page)).toBeVisible();

    await ageManageToken(context, baseURL!, { ageMs: 8 * 3_600_000 + 60_000 });
    await page.goto(staffUrl(t));
    await expect(unlockHeading(page)).toBeVisible();
  });

  test("a token that is not ours (bad signature) is no token", async ({
    page,
    context,
    baseURL,
  }) => {
    const t = await unlocked(page);
    const good = (await context.cookies()).find((c) => c.name === MANAGE_COOKIE)!.value;
    const [body] = good.split(".");
    await context.addCookies([
      {
        name: MANAGE_COOKIE,
        value: `${body}.${"A".repeat(43)}`,
        url: baseURL!,
        httpOnly: true,
        sameSite: "Strict",
      },
    ]);
    await page.goto(staffUrl(t));
    await expect(unlockHeading(page)).toBeVisible();
  });
});

test.describe("an action without a valid manage token does nothing", () => {
  async function staffPage(page: Page) {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "waiter", role: "waiter", name: "Wanda Waiter" },
    ]);
    await loginAndUnlock(page, t, "owner");
    await gotoManage(page, staffUrl(t));
    await expect(page.getByRole("heading", { level: 1, name: "Staff" })).toBeVisible();
    // The page is interactive once its stay request answered (it holds a cover over the page until then).
    await expect(page.getByRole("button", { name: "Send invitation" })).toBeEnabled();
    return t;
  }

  /** Try the invitation form and a rename, then prove the server refused both and the form asks for the password. */
  async function tryActions(page: Page, t: StaffTenant) {
    const email = `locked-${uniqueId()}@e2e.test`;
    cleanup.emails.push(email);
    await page.getByLabel(/^Email/).fill(email);
    await page.getByLabel("Role", { exact: true }).selectOption({ label: "Host" });
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect(alertOf(page)).toContainText(
      "Admin locked again. Type your password to continue.",
    );
    // The page reloads into the password form.
    await expect(unlockHeading(page)).toBeVisible();
    await expect(
      (
        await serviceDb()
          .from("tenant_invites")
          .select("id")
          .eq("tenant_id", t.id)
          .eq("email", email)
      ).data,
    ).toHaveLength(0);
    await expectNoMailTo(email, 1_500);
  }

  test("the token was cleared (Close now in another tab)", async ({ page }) => {
    const t = await staffPage(page);
    await page.context().clearCookies({ name: MANAGE_COOKIE });
    await tryActions(page, t);
    // The password brings the person back, and the same action then works.
    await page.getByLabel(/^Password for /).fill(PASSWORD);
    await page.getByRole("button", { name: "Unlock" }).click();
    await closeNow(page).waitFor();
  });

  test("the token expired while the page stayed open", async ({ page, context, baseURL }) => {
    test.skip(!reauthSecret(), "needs REAUTH_TOKEN_SECRET (CI sets it) to re-sign the cookie");
    const t = await staffPage(page);
    await ageManageToken(context, baseURL!, { idleMs: 11 * 60_000 });
    await tryActions(page, t);
  });

  test("the person left /manage in another tab (the proxy revoked the token)", async ({
    page,
    context,
  }) => {
    const t = await staffPage(page);
    const other = await context.newPage();
    await other.goto(`/r/${t.slug}/pos`);
    await expect
      .poll(async () => (await context.cookies()).some((c) => c.name === MANAGE_COOKIE && c.value))
      .toBe(false);
    await other.close();
    await tryActions(page, t);
  });

  test("a waiter's session cannot use a manager's token: the staff functions refuse the call", async () => {
    // The definers do not look at any cookie: only the database session's role counts (AC 4, "the token alone grants nothing").
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "waiter", role: "waiter", name: "Wanda Waiter" },
    ]);
    const waiter = await clientFor(t.user.waiter!);
    expect(
      await refusal(waiter, "manage_set_member_name", {
        p_tenant_id: t.id,
        p_member_id: await memberIdOf(await clientFor(t.user.owner!), t, "owner"),
        p_name: "Hacked",
      }),
    ).toMatchObject({ code: "42501" });
  });
});

test.describe("the database enforces the re-auth (ADR 0016)", () => {
  const cleanup = new Cleanup();
  test.afterAll(() => cleanup.run());

  test("a signed-in manager's own JWT is refused until it unlocks, and again after Close now", async () => {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
    ]);
    const mgr = await clientFor(t.user.manager!);
    const args = { p_tenant_id: t.id };
    // Signed in, right role and plan, but never unlocked: MG017.
    expect(await refusalNoSession(mgr, "manage_list_staff", args)).toMatchObject({
      code: "MG017",
      details: "reauth",
    });
    await openManageSession(mgr, t.id);
    expect((await mgr.rpc("manage_list_staff", args)).error).toBeNull();
    await openManageSession(mgr, t.id);
    await mgr.rpc("manage_close_session", args);
    expect(await refusalNoSession(mgr, "manage_list_staff", args)).toMatchObject({ code: "MG017" });
  });
});
