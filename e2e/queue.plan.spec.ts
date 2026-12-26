import { expect } from "@playwright/test";
import { test } from "./support/test";
import { emailLogin } from "./helpers";
import { MENU_SLUG, cleanupQueue, groupName, insertEntry } from "./queue-support";

// Spec 005 AC 4, 8 and 13: a restaurant on the Menu plan has no queue (the join page, the entrance screen and the
// staff screen say "Not in your plan"), but a group that already has a live link keeps it, so the guest can still
// see their place and leave. e2e-menu is a fixture on a fixed plan; its group is created directly and removed.

test.beforeAll(() => cleanupQueue(MENU_SLUG));
test.afterEach(() => cleanupQueue(MENU_SLUG));

const NOT_IN_PLAN = { name: "Not in your plan" };

test.describe("the queue on the Menu plan", () => {
  test("the join page, the entrance screen and the staff screen are not in the plan", async ({
    page,
  }) => {
    await page.goto(`/r/${MENU_SLUG}/queue`);
    await expect(page.getByRole("heading", NOT_IN_PLAN)).toBeVisible();
    await expect(page.locator("#queue-name")).toHaveCount(0);

    await page.goto(`/r/${MENU_SLUG}/queue/screen`);
    await expect(page.getByRole("heading", NOT_IN_PLAN)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Please come in" })).toHaveCount(0);

    await emailLogin(page, MENU_SLUG, "waiter@e2e-menu.test", "path", /\/r\/e2e-menu\/(?!login)/);
    await page.goto(`/r/${MENU_SLUG}/pos/queue`);
    await expect(page.getByRole("heading", NOT_IN_PLAN)).toBeVisible();
    await expect(page.getByTestId("queue-entry")).toHaveCount(0);
  });

  test("an existing live link still works after the downgrade: read it, then leave", async ({
    page,
  }) => {
    const name = groupName("Menu");
    const { token } = await insertEntry({ slug: MENU_SLUG, name, party: 3 });
    const link = `/r/${MENU_SLUG}/queue/${token}`;

    await page.goto(link);
    await expect(page.getByTestId("position")).toHaveText("1");
    await expect(page.getByText("3 guests")).toBeVisible();

    await page.getByRole("button", { name: "Leave the queue" }).click();
    await page
      .getByRole("group", { name: /Leave the queue\?/ })
      .getByRole("button", { name: "Yes, leave" })
      .click();
    await expect(page.getByRole("heading", { name: "You left the queue" })).toBeVisible();
    await page.goto(link);
    await expect(page.getByRole("heading", { name: "You left the queue" })).toBeVisible();
  });
});
