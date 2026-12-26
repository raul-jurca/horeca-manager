import { expect } from "@playwright/test";
import { test } from "./support/test";
import { Cleanup } from "./support/invites";
import {
  clientFor,
  createStaffTenant,
  loginAndUnlock,
  loginPos,
  memberIdOf,
  memberRow,
  refusal,
  staffUrl,
} from "./support/staff";

// Spec 006 AC 23, 25, 28 and 38 (plan K3): the kitchen role in the staff page. An owner or manager offers it on
// Service and Full, changes a member to it, and the Menu plan does not offer it (the database says PL001 too).
// Every test builds its own restaurant, so desktop and tablet run side by side.
test.describe.configure({ timeout: 90_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

test("an owner on Service offers kitchen, makes a waiter a kitchen member, who lands on the kitchen display and is 403 elsewhere", async ({
  page,
  browser,
  baseURL,
}) => {
  const t = await createStaffTenant(cleanup, "service", [
    { key: "owner", role: "owner", name: "Olga Owner" },
    { key: "waiter", role: "waiter", name: "Wanda Waiter" },
  ]);
  await loginAndUnlock(page, t, "owner");
  await page.goto(staffUrl(t));
  await expect(page.getByLabel("Role", { exact: true }).locator("option")).toHaveText([
    "Manager",
    "Host",
    "Waiter",
    "Kitchen",
  ]);
  await page.getByLabel("Role of Wanda Waiter").selectOption({ label: "Kitchen" });
  await expect(page.getByRole("status")).toContainText("Done: Wanda Waiter is now Kitchen.");
  await expect(memberRow(page, "Wanda Waiter")).toContainText("Kitchen");

  const context = await browser.newContext({ baseURL });
  try {
    const cook = await context.newPage();
    await loginPos(cook, t, "waiter");
    await expect(cook).toHaveURL(new RegExp(`/r/${t.slug}/pos/kitchen$`));
    for (const path of [
      "/pos/tables",
      `/pos/tables/${t.tableId}`,
      "/pos/orders",
      "/manage",
      "/manage/staff",
    ]) {
      expect((await cook.goto(`/r/${t.slug}${path}`))?.status(), path).toBe(403);
    }
    expect((await cook.goto(`/r/${t.slug}/pos/bar`))?.status()).toBe(200);
  } finally {
    await context.close();
  }
});

test("a manager is offered kitchen too, and the Menu plan offers it to nobody", async ({
  page,
  browser,
  baseURL,
}) => {
  const service = await createStaffTenant(cleanup, "service", [
    { key: "owner", role: "owner", name: "Olga Owner" },
    { key: "manager", role: "manager", name: "Mara Manager" },
  ]);
  await loginAndUnlock(page, service, "manager");
  await page.goto(staffUrl(service));
  await expect(page.getByLabel("Role", { exact: true }).locator("option")).toHaveText([
    "Host",
    "Waiter",
    "Kitchen",
  ]);

  const menu = await createStaffTenant(cleanup, "menu", [
    { key: "owner", role: "owner", name: "Mo Owner" },
    { key: "waiter", role: "waiter", name: "Wim Waiter" },
  ]);
  const context = await browser.newContext({ baseURL });
  try {
    const owner = await context.newPage();
    await loginAndUnlock(owner, menu, "owner");
    await owner.goto(staffUrl(menu));
    await expect(owner.getByLabel("Role", { exact: true }).locator("option")).toHaveText([
      "Manager",
    ]);
    // Around the form: the function refuses with PL001, detail kds.
    const client = await clientFor(menu.user.owner!);
    const res = await refusal(client, "manage_set_member_role", {
      p_tenant_id: menu.id,
      p_member_id: await memberIdOf(client, menu, "waiter"),
      p_role: "kitchen",
    });
    expect(res.code).toBe("PL001");
    expect(res.details).toBe("kds");
  } finally {
    await context.close();
  }
});
