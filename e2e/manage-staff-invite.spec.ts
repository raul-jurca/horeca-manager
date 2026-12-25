import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { PASSWORD } from "./helpers";
import {
  clearMailTo,
  confirmLinkOf,
  expectNoMailTo,
  mailTo,
  waitForMailTo,
} from "./support/mailpit";
import {
  Cleanup,
  createConfirmedUser,
  inviteIdOf,
  openMailLink,
  serviceDb,
  uniqueId,
} from "./support/invites";
import {
  clientFor,
  createStaffTenant,
  loginAndUnlock,
  memberRow,
  refusal,
  staffUrl,
  type StaffTenant,
  type StaffUser,
} from "./support/staff";

// Spec 006 AC 23 (invite, resend, revoke, who may give which role) and AC 22 (the list after an acceptance).
// One restaurant on the Service plan per describe, built by the fixture; everything is unique to the run.
//
// The acceptance test follows the email link: it reads the repository's NEW Auth templates (/auth/confirm). A local
// Supabase Auth started before those templates (links to /auth/v1/verify) cannot run it; CI starts fresh.
const SUBJECT_NEW = "You are invited";
const REFUSED = "This invite can't be used";

// Each test builds a restaurant, signs in, passes the password gate and waits for mail: more than the default 30 s.
test.describe.configure({ timeout: 90_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

async function ownerPage(browser: Browser, baseURL: string | undefined, t: StaffTenant) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await loginAndUnlock(page, t, "owner");
  await page.goto(staffUrl(t));
  await expect(page.getByRole("heading", { level: 1, name: "Staff" })).toBeVisible();
  return { context, page };
}

async function invite(page: Page, email: string, role: string) {
  await page.getByLabel(/^Email/).fill(email);
  await page.getByLabel("Role", { exact: true }).selectOption({ label: role });
  await page.getByRole("button", { name: "Send invitation" }).click();
}

const status = (page: Page) => page.getByRole("status");
const alertOf = (page: Page) => page.getByRole("alert").filter({ hasText: "Error:" });
const openInvites = (page: Page) => page.getByRole("region", { name: "Open invitations" });

test.describe("an owner invites a waiter", () => {
  test.describe.configure({ mode: "serial" });

  // Fresh per attempt (retries rerun beforeAll): an address a failed attempt already registered would change the mail.
  let email = "";
  let t: StaffTenant;
  let owner: Page;
  let ownerContext: BrowserContext;

  test.beforeAll(async ({ browser, baseURL }) => {
    email = `waiter-${uniqueId()}@e2e.test`;
    cleanup.emails.push(email);
    t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
    ]);
    await clearMailTo(email);
    ({ context: ownerContext, page: owner } = await ownerPage(browser, baseURL, t));
  });
  test.afterAll(async () => {
    await ownerContext?.close();
    await clearMailTo(email);
  });

  test("an owner is offered manager, host and waiter, and the invitation is mailed and listed", async () => {
    await expect(owner.getByLabel("Role", { exact: true }).locator("option")).toHaveText([
      "Manager",
      "Host",
      "Waiter",
    ]);
    await invite(owner, email, "Waiter");
    await expect(status(owner)).toContainText(`Done: Invitation sent to ${email}.`);
    await waitForMailTo(email);

    const row = openInvites(owner).getByRole("listitem").filter({ hasText: email });
    await expect(row).toContainText("Waiter");
    await expect(row).toContainText(/Sent, valid until/);
    // The form is empty again and the seats line counts the open invitation (owner, manager, invite).
    await expect(owner.getByLabel(/^Email/)).toHaveValue("");
    await expect(owner.getByText("3 of 15 staff accounts")).toBeVisible();
  });

  test("the same email twice is refused in words, and nothing more is mailed", async () => {
    const before = (await mailTo(email)).length;
    await invite(owner, email, "Waiter");
    await expect(alertOf(owner)).toContainText(
      "There is already an open invitation for that email.",
    );
    expect((await mailTo(email)).length).toBe(before);
  });

  test("an existing member's email is refused: they are already on the team", async () => {
    await invite(owner, t.user.manager!.email, "Waiter");
    await expect(alertOf(owner)).toContainText("already on your team");
    await expect(openInvites(owner).getByText(t.user.manager!.email)).toHaveCount(0);
  });

  test("Resend mails the invitation again and keeps it open", async () => {
    await clearMailTo(email);
    await owner.getByRole("button", { name: `Resend ${email}` }).click();
    await expect(status(owner)).toContainText(`Invitation sent again to ${email}.`);
    await waitForMailTo(email);
    await expect(openInvites(owner).getByText(email)).toBeVisible();
  });

  test("the invitee follows the link, sets a password and joins as a waiter, Active", async ({
    browser,
    baseURL,
  }) => {
    const inviteId = await inviteIdOf(t.slug, email);
    const { context, page } = await openMailLink(browser, baseURL!, (await mailTo(email))[0]!);
    try {
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page).toHaveURL(new RegExp(`/invite/${inviteId}$`));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Join ${t.name}`);
      await page.locator("#invite-new-password").fill(PASSWORD);
      await page.locator("#invite-confirm-password").fill(PASSWORD);
      await page.locator("#invite-display-name").fill("Wanda Waiter");
      await page.getByRole("button", { name: "Accept invitation" }).click();
      // A waiter lands in the POS, not in Admin. Soft: DEFECT D1 (acceptInviteResultSchema only allows
      // member_role "owner", so a staff acceptance succeeds in the database but the action answers "unavailable"
      // and the page stays on the invitation). The rest of the test still checks what the acceptance did.
      await expect.soft(page).toHaveURL(new RegExp(`/r/${t.slug}/pos`));
      // The link is used up.
      await page.goto(`/invite/${inviteId}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(REFUSED);
    } finally {
      await context.close();
    }

    await owner.goto(staffUrl(t));
    const row = memberRow(owner, "Wanda Waiter");
    await expect(row).toContainText("Waiter");
    await expect(row).toContainText("Active");
    await expect(row).toContainText(email);
    await expect(openInvites(owner).getByText(email)).toHaveCount(0);
    await expect(owner.getByText("3 accounts · 3 active")).toBeVisible();
    await expect(owner.getByText("3 of 15 staff accounts")).toBeVisible();
  });

  test("the email is the invitation template of the repository (subject and link to /auth/confirm)", async ({
    baseURL,
  }) => {
    // Fails only on a local Auth started with the old templates (subject "You've been invited", /auth/v1/verify).
    const message = (await mailTo(email))[0]!;
    expect(message.Subject).toBe(SUBJECT_NEW);
    expect(await confirmLinkOf(message, baseURL!)).toContain("/auth/confirm?");
  });
});

test.describe("revoking an invitation", () => {
  test("Revoke asks first, removes it from the list and kills the link", async ({
    browser,
    baseURL,
  }) => {
    const email = `revoked-${uniqueId()}@e2e.test`;
    cleanup.emails.push(email);
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
    ]);
    await clearMailTo(email);
    await createConfirmedUser(email, PASSWORD);
    const { context, page } = await ownerPage(browser, baseURL, t);
    try {
      await invite(page, email, "Host");
      await expect(status(page)).toContainText(`Invitation sent to ${email}.`);
      await waitForMailTo(email);
      const inviteId = await inviteIdOf(t.slug, email);

      await page.getByRole("button", { name: `Revoke ${email}` }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(`Revoke the invitation for ${email}?`);
      // Cancel changes nothing.
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(openInvites(page).getByText(email)).toBeVisible();

      await page.getByRole("button", { name: `Revoke ${email}` }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Revoke", exact: true }).click();
      await expect(status(page)).toContainText(`Invitation for ${email} revoked.`);
      await expect(openInvites(page).getByText(email)).toHaveCount(0);
      await expect(page.getByText("1 of 15 staff accounts")).toBeVisible();

      // The invited person (an existing account) cannot accept it any more: IV005 invite_revoked.
      const err = await refusal(await clientFor({ email } as StaffUser), "accept_invite", {
        p_invite_id: inviteId,
        p_display_name: "Late Guest",
      });
      expect(err).toMatchObject({ code: "IV005", message: "invite_revoked" });
      const row = await serviceDb()
        .from("tenant_invites")
        .select("revoked_at")
        .eq("id", inviteId)
        .single();
      expect(row.data?.revoked_at).not.toBeNull();
    } finally {
      await context.close();
      await clearMailTo(email);
    }
  });
});

test.describe("a manager invites", () => {
  test("host and waiter only: no manager option, and the invitation is mailed", async ({
    browser,
    baseURL,
  }) => {
    const hostEmail = `host-${uniqueId()}@e2e.test`;
    cleanup.emails.push(hostEmail);
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
    ]);
    await clearMailTo(hostEmail);
    const context = await browser.newContext({ baseURL });
    try {
      const page = await context.newPage();
      await loginAndUnlock(page, t, "manager");
      await page.goto(staffUrl(t));
      const roles = page.getByLabel("Role", { exact: true });
      await expect(roles.locator("option")).toHaveText(["Host", "Waiter"]);
      await invite(page, hostEmail, "Host");
      await expect(status(page)).toContainText(`Invitation sent to ${hostEmail}.`);
      await waitForMailTo(hostEmail);
      await expect(openInvites(page).getByText(hostEmail)).toBeVisible();
    } finally {
      await context.close();
      await clearMailTo(hostEmail);
    }
  });

  test("an invitation to a manager fails when sent around the form", async () => {
    // The picker hides it; the database refuses it for a manager (Q-Z). No mail is sent either.
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
    ]);
    const nobody = `nobody-${uniqueId()}@e2e.test`;
    const err = await refusal(await clientFor(t.user.manager!), "manage_invite_staff", {
      p_tenant_id: t.id,
      p_email: nobody,
      p_role: "manager",
    });
    expect(err).toMatchObject({ code: "42501", message: "forbidden", details: "role_rule" });
    await expectNoMailTo(nobody, 1_500);
  });
});
