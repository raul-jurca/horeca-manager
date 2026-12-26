import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { demoLogin, unlockManage } from "./helpers";
import { signedIn } from "./pos-support";
import { Cleanup, inviteIdOf, serviceDb, uniqueId } from "./support/invites";
import { clearMailTo, expectNoMailTo, mailTo } from "./support/mailpit";
import {
  clientFor,
  openManageSession,
  createStaffTenant,
  listMembers,
  loginAndUnlock,
  memberRow,
  refusal,
  staffUrl,
  type StaffTenant,
} from "./support/staff";

// Spec 006 AC 23 (roles offered fit the plan), 24 (`max_staff`), the invite rate limits of AC 23, and AC 27 (the
// demo restaurant's team). Every test that changes anything builds its own restaurant (fixture e2e_staff_tenant).
test.describe.configure({ timeout: 90_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const status = (page: Page) => page.getByRole("status");
const alertOf = (page: Page) => page.getByRole("alert").filter({ hasText: "Error:" });
const sendForm = async (page: Page, email: string, role: string) => {
  await page.getByLabel(/^Email/).fill(email);
  await page.getByLabel("Role", { exact: true }).selectOption({ label: role });
  await page.getByRole("button", { name: "Send invitation" }).click();
};
async function open(page: Page, t: StaffTenant, key: string) {
  await loginAndUnlock(page, t, key);
  await page.goto(staffUrl(t));
  await expect(page.getByRole("heading", { level: 1, name: "Staff" })).toBeVisible();
}

test.describe("max_staff on the Menu plan (3)", () => {
  test("open invitations count as seats; invite, turn-on and a stale form are refused at the limit with the plan message", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "menu", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
      { key: "host", role: "host", name: "Hanna Host", active: false },
    ]);
    const lateEmail = `late-${uniqueId()}@e2e.test`;
    cleanup.emails.push(lateEmail);
    await clearMailTo(lateEmail);
    await open(page, t, "owner");

    // Active members only: the turned-off host takes no seat. Menu offers the manager role only.
    await expect(page.getByText("2 of 3 staff accounts")).toBeVisible();
    await expect(page.getByLabel("Role", { exact: true }).locator("option")).toHaveText([
      "Manager",
    ]);
    await expect(page.getByRole("button", { name: "Send invitation" })).toBeEnabled();

    // Someone else takes the last seat with an invitation while this page is still open (no email is sent by the
    // database call; the invitation is real and open).
    const owner = await openManageSession(await clientFor(t.user.owner!), t.id);
    const taken = `taken-${uniqueId()}@e2e.test`;
    const res = await owner.rpc("manage_invite_staff", {
      p_tenant_id: t.id,
      p_email: taken,
      p_role: "manager",
    });
    expect(res.error).toBeNull();

    // The stale form: refused in the plan's words, nothing mailed, no new invitation.
    await sendForm(page, lateEmail, "Manager");
    await expect(alertOf(page)).toContainText("Your plan allows 3 staff accounts.");
    await expectNoMailTo(lateEmail, 1_500);
    expect(
      (await serviceDb().from("tenant_invites").select("id").eq("email", lateEmail)).data,
    ).toHaveLength(0);

    // A fresh page shows the open invitation as a seat and no longer lets you try.
    await page.reload();
    await expect(page.getByText("3 of 3 staff accounts")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send invitation" })).toBeDisabled();
    await expect(page.getByText(/All staff accounts are in use/)).toBeVisible();
    await expect(page.getByRole("region", { name: "Open invitations" })).toContainText(taken);

    // Turning the host on needs a seat too.
    await page.getByRole("button", { name: "Turn on Hanna Host" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Turn on", exact: true }).click();
    await expect(alertOf(page)).toContainText("Your plan allows 3 staff accounts.");
    await expect(memberRow(page, "Hanna Host")).toContainText("Off");

    // Revoking the invitation frees the seat; now the host can be turned on.
    await page.getByRole("button", { name: `Revoke ${taken}` }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Revoke", exact: true }).click();
    await expect(status(page)).toContainText(`Invitation for ${taken} revoked.`);
    await expect(page.getByText("2 of 3 staff accounts")).toBeVisible();
    await page.getByRole("button", { name: "Turn on Hanna Host" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Turn on", exact: true }).click();
    await expect(status(page)).toContainText("Done: Hanna Host is turned on.");
    await expect(page.getByText("3 of 3 staff accounts")).toBeVisible();
    await clearMailTo(lateEmail);
  });

  test("a manager on the Menu plan has nothing to offer: no manager role, no host or waiter", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "menu", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
    ]);
    await open(page, t, "manager");
    await expect(page.getByText("Your role and plan do not allow inviting anyone.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send invitation" })).toHaveCount(0);
    // Around the form: a manager, a host and a waiter are each refused for their own reason.
    const mgr = await clientFor(t.user.manager!);
    const nobody = `nobody-${uniqueId()}@e2e.test`;
    expect(
      await refusal(mgr, "manage_invite_staff", {
        p_tenant_id: t.id,
        p_email: nobody,
        p_role: "manager",
      }),
    ).toMatchObject({ code: "42501", details: "role_rule" });
    // PL001: the Menu plan opens nothing for a waiter or a host (the owner may try; the plan refuses).
    const owner = await clientFor(t.user.owner!);
    for (const role of ["waiter", "host"]) {
      expect(
        await refusal(owner, "manage_invite_staff", {
          p_tenant_id: t.id,
          p_email: nobody,
          p_role: role,
        }),
        role,
      ).toMatchObject({ code: "PL001" });
    }
    expect(await mailTo(nobody)).toHaveLength(0);
  });
});

test.describe("invitation rate limits", () => {
  test("20 invitation emails an hour per restaurant, and 5 sends an hour per invitation, refused with their own messages", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
    ]);
    const id = uniqueId();
    const first = `first-${id}@e2e.test`;
    const blocked = `blocked-${id}@e2e.test`;
    cleanup.emails.push(first, blocked);
    await Promise.all([clearMailTo(first), clearMailTo(blocked)]);
    const db = serviceDb();
    const owner = await openManageSession(await clientFor(t.user.owner!), t.id);

    // An invitation that has already been sent 5 times in the last hour cannot be resent.
    const made = await owner.rpc("manage_invite_staff", {
      p_tenant_id: t.id,
      p_email: first,
      p_role: "waiter",
    });
    expect(made.error).toBeNull();
    const inviteId = await inviteIdOf(t.slug, first);
    const rows = await db.rpc("e2e_staff_sends", { p_slug: t.slug, p_n: 4, p_invite_id: inviteId });
    expect(rows.error).toBeNull(); // the invitation itself was the 5th send (audit row of manage_invite_staff)
    await open(page, t, "owner");
    await page.getByRole("button", { name: `Resend ${first}` }).click();
    await expect(alertOf(page)).toContainText(
      "This invitation was sent 5 times in the last hour. Try again later.",
    );
    await expectNoMailTo(first, 1_500);

    // The restaurant has sent 20 invitation emails in the last hour: a new invitation is refused.
    const fill = await db.rpc("e2e_staff_sends", { p_slug: t.slug, p_n: 20 });
    expect(fill.error).toBeNull();
    await sendForm(page, blocked, "Host");
    await expect(alertOf(page)).toContainText(
      "Your restaurant sent 20 invitation emails in the last hour. Try again later.",
    );
    await expectNoMailTo(blocked, 1_500);
    expect((await db.from("tenant_invites").select("id").eq("email", blocked)).data).toHaveLength(
      0,
    );
    // The form keeps what was typed so nothing is lost.
    await expect(page.getByLabel(/^Email/)).toHaveValue(blocked);
  });
});

test.describe("the demo restaurant's team", () => {
  test("a demo manager sees the team read-only: no invite form, no controls", async ({ page }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page);
    await page.goto("/r/bistro/manage/staff");
    await expect(
      page.getByText("This is the demo restaurant: the team is read-only here."),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Invite someone" })).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Rename|Turn o|Remove|Resend|Revoke/ }),
    ).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Team" }).getByRole("combobox")).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Team" }).getByRole("listitem").first(),
    ).toBeVisible();
  });

  test("demo members can't be renamed, changed, turned off or removed, and invitations are refused, even around the page", async () => {
    const mgr = await signedIn("manager@bistro.demo");
    const tenantId = "10000000-0000-0000-0000-000000000001";
    const before = await listMembers(mgr, tenantId);
    expect(before.length).toBeGreaterThan(2);
    const target = before.find((m) => m.role === "waiter")!;
    const args = { p_tenant_id: tenantId, p_member_id: target.member_id };
    const locked = { code: "MG014", message: "demo_locked", details: "members" };
    expect(
      await refusal(mgr, "manage_set_member_name", { ...args, p_name: "Renamed" }),
    ).toMatchObject(locked);
    expect(await refusal(mgr, "manage_set_member_role", { ...args, p_role: "host" })).toMatchObject(
      locked,
    );
    expect(
      await refusal(mgr, "manage_set_member_active", { ...args, p_active: false }),
    ).toMatchObject(locked);
    expect(await refusal(mgr, "manage_remove_member", args)).toMatchObject(locked);
    expect(
      await refusal(mgr, "manage_invite_staff", {
        p_tenant_id: tenantId,
        p_email: `demo-${uniqueId()}@e2e.test`,
        p_role: "waiter",
      }),
    ).toMatchObject({ code: "MG014", details: "invites" });
    // Nothing changed.
    expect(await listMembers(mgr, tenantId)).toEqual(before);
  });
});
