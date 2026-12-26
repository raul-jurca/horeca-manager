import { expect } from "@playwright/test";
import { test } from "./support/test";
import { demoLogin, emailLogin, MANAGE_LANDING, unlockManage } from "./helpers";

// Spec 006 AC 19-27, 32 (what the screens show). Read-only on purpose: the changes themselves (roles, turn off,
// remove, invite limits) belong to the qa task A4, with fixtures of their own.
test.describe("/manage/staff", () => {
  test("a manager sees the team, the seats and the open invitations, with only host and waiter to give", async ({
    page,
  }) => {
    await emailLogin(page, "barul-vechi", "manager@barul-vechi.demo", "path", MANAGE_LANDING);
    await unlockManage(page);
    await page
      .getByRole("navigation", { name: "Admin" })
      .getByRole("link", { name: "Staff" })
      .click();
    await expect(page).toHaveURL(/\/r\/barul-vechi\/manage\/staff$/);
    await expect(page.getByRole("heading", { level: 1, name: "Staff" })).toBeVisible();
    await expect(page.getByText(/staff accounts$/)).toBeVisible();

    const team = page.getByRole("region", { name: "Team" });
    await expect(team.getByText("You", { exact: true })).toBeVisible();
    await expect(team.getByText("Active").first()).toBeVisible();
    await expect(team.getByText(/^Last active: /).first()).toBeVisible();
    // Never an owner option, and a manager gives host, waiter and kitchen only.
    await expect(page.getByLabel("Role", { exact: true }).locator("option")).toHaveText([
      "Host",
      "Waiter",
      "Kitchen",
    ]);

    const invites = page.getByRole("region", { name: "Open invitations" });
    await expect(invites.getByText("new.waiter@barul-vechi.demo")).toBeVisible();
    await expect(
      invites.getByRole("button", { name: "Resend new.waiter@barul-vechi.demo" }),
    ).toBeVisible();
    // The platform's owner invitation is shown as pending, without Resend or Revoke.
    await expect(invites.getByText("Owner invitation, managed by the platform")).toBeVisible();
    await expect(invites.getByRole("button", { name: /owner@barul-vechi.demo/ })).toHaveCount(0);
  });

  test("the demo restaurant's team is read-only", async ({ page }) => {
    await demoLogin(page, "bistro", "manager");
    await unlockManage(page);
    await page.goto("/r/bistro/manage/staff");
    await expect(
      page.getByText("This is the demo restaurant: the team is read-only here."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Send invitation|Remove|Turn off|Rename/ }),
    ).toHaveCount(0);
  });
});
