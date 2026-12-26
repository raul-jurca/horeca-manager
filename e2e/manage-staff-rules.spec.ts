import { expect, type Page } from "@playwright/test";
import { test } from "./support/test";
import { Cleanup } from "./support/invites";
import {
  canJoinTopic,
  clientFor,
  openManageSession,
  createStaffTenant,
  listMembers,
  loginRefused,
  loginAndUnlock,
  loginPos,
  memberIdOf,
  memberRow,
  refusal,
  staffUrl,
  type StaffTenant,
} from "./support/staff";
import { serviceDb } from "./support/invites";

// Spec 006 AC 22, 25, 26 (and the rules of AC 24 that are not about seats): changing, turning off and removing
// people from /manage/staff, and the Q-Z rules behind the controls. Every test builds its own restaurant
// (fixture e2e_staff_tenant), so desktop and tablet run side by side and nothing depends on test order.
//
// The page offers no control for yourself, for an owner or for a manager the viewer may not touch, so those rules
// are proven twice: the controls are absent, and the database function refuses the same call made directly with
// the user's own session (the path an attacker would take, around the form).
test.describe.configure({ timeout: 90_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const status = (page: Page) => page.getByRole("status");

async function open(page: Page, t: StaffTenant, key: string) {
  await loginAndUnlock(page, t, key);
  await page.goto(staffUrl(t));
  await expect(page.getByRole("heading", { level: 1, name: "Staff" })).toBeVisible();
}

test.describe("changing a person", () => {
  test("an owner renames and changes the role of a waiter; both stay after a reload", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "waiter", role: "waiter", name: "Wanda Waiter" },
    ]);
    await open(page, t, "owner");

    await page.getByRole("button", { name: "Rename Wanda Waiter" }).click();
    await page.getByLabel("Name of Wanda Waiter").fill("Wanda Wells");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(status(page)).toContainText("Done: Saved: Wanda Wells.");
    await expect(memberRow(page, "Wanda Wells")).toContainText("Waiter");

    await page.getByLabel("Role of Wanda Wells").selectOption({ label: "Host" });
    await expect(status(page)).toContainText("Done: Wanda Wells is now Host.");
    await expect(memberRow(page, "Wanda Wells")).toContainText("Host");

    await page.reload();
    const row = memberRow(page, "Wanda Wells");
    await expect(row).toContainText("Host");
    await expect(row).toContainText("Active");
    // Filters carry counts, and the line counts every account.
    await expect(page.getByText("2 accounts · 2 active")).toBeVisible();
    await page.getByRole("button", { name: "Host (1)" }).click();
    await expect(memberRow(page, "Wanda Wells")).toBeVisible();
    await expect(memberRow(page, "Olga Owner")).toHaveCount(0);
  });

  test("a blank name is refused by the form and by the database", async ({ page }) => {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "waiter", role: "waiter", name: "Wanda Waiter" },
    ]);
    await open(page, t, "owner");
    await page.getByRole("button", { name: "Rename Wanda Waiter" }).click();
    await page.getByLabel("Name of Wanda Waiter").fill("   ");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByLabel("Name of Wanda Waiter")).toBeVisible();
    const owner = await clientFor(t.user.owner!);
    const err = await refusal(owner, "manage_set_member_name", {
      p_tenant_id: t.id,
      p_member_id: await memberIdOf(owner, t, "waiter"),
      p_name: "   ",
    });
    expect(err).toMatchObject({ code: "22023", details: "name" });
    // Whatever the form did, the name is unchanged.
    expect((await listMembers(owner, t.id)).map((m) => m.display_name)).toContain("Wanda Waiter");
  });
});

test.describe("who may change whom (Q-Z)", () => {
  test("a manager changes host and waiter members only; owners, managers and themselves have no controls and are refused around the form", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "owner2", role: "owner", name: "Oscar Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
      { key: "manager2", role: "manager", name: "Milo Manager" },
      { key: "host", role: "host", name: "Hanna Host" },
      { key: "waiter", role: "waiter", name: "Wanda Waiter" },
    ]);
    await open(page, t, "manager");

    // What the manager may touch: a role list of host and waiter, rename, turn off, remove.
    const host = memberRow(page, "Hanna Host");
    await expect(page.getByLabel("Role of Hanna Host").locator("option")).toHaveText([
      "Host",
      "Waiter",
      "Kitchen",
    ]);
    for (const verb of ["Rename", "Turn off", "Remove"]) {
      await expect(host.getByRole("button", { name: `${verb} Hanna Host` })).toBeVisible();
    }
    // What they may not: owners, the other manager, and themselves.
    for (const name of ["Olga Owner", "Oscar Owner", "Milo Manager", "Mara Manager"]) {
      const row = memberRow(page, name);
      await expect(row).toBeVisible();
      await expect(row.getByRole("button")).toHaveCount(0);
      await expect(row.getByRole("combobox")).toHaveCount(0);
    }
    await expect(memberRow(page, "Mara Manager")).toContainText("You");
    await expect(page.getByText("Change your own name in My account.")).toBeVisible();

    // The same calls made directly.
    const mgr = await clientFor(t.user.manager!);
    const id = (key: string) => memberIdOf(mgr, t, key);
    const args = async (key: string) => ({ p_tenant_id: t.id, p_member_id: await id(key) });
    const roleRule = { code: "42501", message: "forbidden", details: "role_rule" };
    for (const key of ["owner2", "manager2"]) {
      expect(
        await refusal(mgr, "manage_set_member_role", { ...(await args(key)), p_role: "waiter" }),
        `role of ${key}`,
      ).toMatchObject(roleRule);
      expect(
        await refusal(mgr, "manage_set_member_active", { ...(await args(key)), p_active: false }),
        `off ${key}`,
      ).toMatchObject(roleRule);
      expect(
        await refusal(mgr, "manage_remove_member", await args(key)),
        `remove ${key}`,
      ).toMatchObject(roleRule);
    }
    // Making someone a manager is the owner's alone; nobody is made an owner here.
    expect(
      await refusal(mgr, "manage_set_member_role", { ...(await args("host")), p_role: "manager" }),
    ).toMatchObject(roleRule);
    expect(
      await refusal(mgr, "manage_set_member_role", { ...(await args("host")), p_role: "owner" }),
    ).toMatchObject({ code: "42501", details: "owner_role" });
    // Nobody changes, turns off or removes themselves.
    const self = { code: "42501", message: "forbidden", details: "self" };
    expect(
      await refusal(mgr, "manage_set_member_role", { ...(await args("manager")), p_role: "host" }),
    ).toMatchObject(self);
    expect(
      await refusal(mgr, "manage_set_member_active", {
        ...(await args("manager")),
        p_active: false,
      }),
    ).toMatchObject(self);
    expect(await refusal(mgr, "manage_remove_member", await args("manager"))).toMatchObject(self);

    // Nothing changed.
    const after = await listMembers(mgr, t.id);
    expect(after.map((m) => [m.display_name, m.role, m.active])).toEqual(
      expect.arrayContaining([
        ["Oscar Owner", "owner", true],
        ["Milo Manager", "manager", true],
        ["Hanna Host", "host", true],
        ["Mara Manager", "manager", true],
      ]),
    );
  });

  test("an owner gives and takes the manager role; nobody changes their own role", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "owner2", role: "owner", name: "Oscar Owner" },
      { key: "host", role: "host", name: "Hanna Host" },
    ]);
    await open(page, t, "owner");
    await expect(page.getByLabel("Role of Hanna Host").locator("option")).toHaveText([
      "Manager",
      "Host",
      "Waiter",
      "Kitchen",
    ]);
    await page.getByLabel("Role of Hanna Host").selectOption({ label: "Manager" });
    await expect(status(page)).toContainText("Done: Hanna Host is now Manager.");
    await expect(memberRow(page, "Hanna Host")).toContainText("Manager");
    // Not even an owner changes their own role (and owners are never touched from this page).
    await expect(memberRow(page, "Olga Owner")).toContainText("You");
    await expect(memberRow(page, "Olga Owner").getByRole("combobox")).toHaveCount(0);
    const owner = await clientFor(t.user.owner!);
    expect(
      await refusal(owner, "manage_set_member_role", {
        p_tenant_id: t.id,
        p_member_id: await memberIdOf(owner, t, "owner"),
        p_role: "manager",
      }),
    ).toMatchObject({ code: "42501", details: "self" });
  });

  test("the last active owner cannot be changed, turned off or removed, by themselves or by a manager (MG007)", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
    ]);
    await open(page, t, "owner");
    // The page has no control for an owner at all: the rule is the database's.
    await expect(memberRow(page, "Olga Owner").getByRole("button")).toHaveCount(0);

    const lastOwner = { code: "MG007", message: "last_owner" };
    for (const who of ["owner", "manager"] as const) {
      const client = await clientFor(t.user[who]!);
      const target = { p_tenant_id: t.id, p_member_id: await memberIdOf(client, t, "owner") };
      expect(
        await refusal(client, "manage_set_member_role", { ...target, p_role: "manager" }),
        `${who} role`,
      ).toMatchObject(lastOwner);
      expect(
        await refusal(client, "manage_set_member_active", { ...target, p_active: false }),
        `${who} off`,
      ).toMatchObject(lastOwner);
      expect(await refusal(client, "manage_remove_member", target), `${who} remove`).toMatchObject(
        lastOwner,
      );
    }
    const members = await listMembers(await clientFor(t.user.owner!), t.id);
    expect(members.find((m) => m.display_name === "Olga Owner")).toMatchObject({
      role: "owner",
      active: true,
    });
  });
});

test.describe("turning someone off and on, and removing them", () => {
  test("a turned-off waiter gets the 'access is off' page, every call and the live channel are refused; turning on restores it", async ({
    browser,
    baseURL,
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "waiter", role: "waiter", name: "Wanda Waiter" },
    ]);
    const topic = `tenant:${t.id}:orders`;
    // The waiter is signed in (page and API client) before they are turned off.
    const waiterContext = await browser.newContext({ baseURL });
    try {
      const waiterPage = await waiterContext.newPage();
      await loginPos(waiterPage, t, "waiter");
      const waiter = await clientFor(t.user.waiter!);
      const open1 = await waiter.rpc("pos_open_order", {
        p_tenant_id: t.id,
        p_table_id: t.tableId,
        p_guest_count: 2,
      });
      expect(open1.error).toBeNull();
      expect(await canJoinTopic(waiter, topic)).toBe(true);
      expect((await waiter.from("orders").select("id")).data).toHaveLength(1);

      await open(page, t, "owner");
      await expect(page.getByText("2 accounts · 2 active")).toBeVisible();
      await page.getByRole("button", { name: "Turn off Wanda Waiter" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText("Turn off Wanda Waiter?");
      await dialog.getByRole("button", { name: "Turn off", exact: true }).click();
      await expect(status(page)).toContainText("Done: Wanda Waiter is turned off.");
      const row = memberRow(page, "Wanda Waiter");
      await expect(row).toContainText("Off");
      await expect(row).not.toContainText("Active");
      await expect(page.getByText("2 accounts · 1 active")).toBeVisible();

      // The waiter's next request: 403 and the words of the spec.
      const res = await waiterPage.goto(`/r/${t.slug}/pos`);
      expect(res?.status()).toBe(403);
      await expect(
        waiterPage.getByRole("heading", { level: 1, name: `Your access to ${t.name} is off` }),
      ).toBeVisible();
      await waiterPage.goto(`/r/${t.slug}/pos/orders`);
      await expect(waiterPage.getByRole("heading", { level: 1 })).toHaveText(
        `Your access to ${t.name} is off`,
      );

      // Around the page, with the session the waiter still holds: refused, empty, and no channel.
      const err = await refusal(waiter, "pos_open_order", {
        p_tenant_id: t.id,
        p_table_id: t.tableId,
        p_guest_count: 2,
      });
      expect(err.code).toBe("42501");
      expect((await waiter.from("orders").select("id")).data).toHaveLength(0);
      expect(await canJoinTopic(waiter, topic)).toBe(false);

      // Turn on again: everything comes back.
      await page.getByRole("button", { name: "Turn on Wanda Waiter" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Turn on", exact: true }).click();
      await expect(status(page)).toContainText("Done: Wanda Waiter is turned on.");
      await expect(memberRow(page, "Wanda Waiter")).toContainText("Active");
      await expect(page.getByText("2 accounts · 2 active")).toBeVisible();
      const back = await waiterPage.goto(`/r/${t.slug}/pos`);
      expect(back?.status()).toBe(200);
      expect((await waiter.from("orders").select("id")).data).toHaveLength(1);
      expect(await canJoinTopic(waiter, topic)).toBe(true);
    } finally {
      await waiterContext.close();
    }
  });

  test("a turned-off member cannot sign in, and an invitation for them is refused (turn them on instead)", async ({
    browser,
    baseURL,
  }) => {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "host", role: "host", name: "Hanna Host", active: false },
    ]);
    const owner = await openManageSession(await clientFor(t.user.owner!), t.id);
    const inv = await owner.rpc("manage_invite_staff", {
      p_tenant_id: t.id,
      p_email: t.user.host!.email,
      p_role: "host",
    });
    // The invitation for someone already on the team (turned off) is refused: turn them on instead.
    expect(inv.error?.details).toBe("already_member");
    const context = await browser.newContext({ baseURL });
    try {
      const page = await context.newPage();
      await loginRefused(page, t, t.user.host!.email, `Your access to ${t.name} is off.`);
      // No session was left behind: the POS sends them to the login form.
      await page.goto(`/r/${t.slug}/pos`);
      await expect(page).toHaveURL(new RegExp(`/r/${t.slug}/login`));
    } finally {
      await context.close();
    }
  });

  test("Remove deletes the membership but keeps the account and the history (orders)", async ({
    browser,
    baseURL,
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "service", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "waiter", role: "waiter", name: "Wanda Waiter" },
    ]);
    const waiter = await clientFor(t.user.waiter!);
    const order = await waiter.rpc("pos_open_order", {
      p_tenant_id: t.id,
      p_table_id: t.tableId,
      p_guest_count: 2,
    });
    expect(order.error).toBeNull();
    await open(page, t, "owner");

    await page.getByRole("button", { name: "Remove Wanda Waiter" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Remove Wanda Waiter?");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(memberRow(page, "Wanda Waiter")).toBeVisible();

    await page.getByRole("button", { name: "Remove Wanda Waiter" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
    await expect(status(page)).toContainText("Done: Wanda Waiter was removed.");
    await expect(memberRow(page, "Wanda Waiter")).toHaveCount(0);
    await expect(page.getByText("1 account · 1 active")).toBeVisible();

    // History stays: the order still names her, and her account exists.
    const db = serviceDb();
    const orders = await db.from("orders").select("id, opened_by").eq("tenant_id", t.id);
    expect(orders.data).toEqual([expect.objectContaining({ opened_by: t.user.waiter!.id })]);
    const account = await db.auth.admin.getUserById(t.user.waiter!.id);
    expect(account.data.user?.email).toBe(t.user.waiter!.email);

    // She is no longer staff here: the sign-in form says so.
    const context = await browser.newContext({ baseURL });
    try {
      const p = await context.newPage();
      await loginRefused(p, t, t.user.waiter!.email);
    } finally {
      await context.close();
    }
  });
});
