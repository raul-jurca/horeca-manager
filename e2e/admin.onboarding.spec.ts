import { expect, test, type Browser, type Page } from "@playwright/test";
import { emailLogin } from "./helpers";
import { FORMAT_SLUG, FORMAT_TENANT_ID, OWNER_EMAIL, adminSignIn } from "./admin-support";

// Spec 009 amendment 2, AC 20 (E2E). The restaurant of the serial block is created and deleted through the
// admin UI itself (no service-role teardown). Its slug is unique to the run and never starts with `e2e-`
// (the database refuses that prefix with slug_reserved).

const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toLowerCase();
const SLUG = `run-${RUN_ID}`;
const NAME = `Run ${RUN_ID}`;
const INVITE_EMAIL = `owner@${SLUG}.test`;

const MSG = {
  reserved: "That slug is reserved. Choose another one.",
  taken: "A restaurant with that slug already exists. Choose another one.",
  notEmpty: /This restaurant is not empty, so it cannot be deleted\./,
};

/** Fill the "New restaurant" form and submit it. The plan has no default, so it is always chosen. */
async function fillNewRestaurant(page: Page, name: string, slug: string, plan = "Menu") {
  await page.goto("/admin/tenants/new");
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByRole("textbox", { name: "Slug", exact: true }).fill(slug);
  await page.getByRole("combobox", { name: "Plan", exact: true }).selectOption({ label: plan });
  await page.getByRole("button", { name: "Create restaurant" }).click();
}

async function adminPage(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await adminSignIn(page);
  return { context, page };
}

test.describe("restaurant onboarding", () => {
  test.describe.configure({ mode: "serial" });

  let page: Page;
  let close: () => Promise<void>;
  let detailsUrl = "";

  test.beforeAll(async ({ browser, baseURL }) => {
    const admin = await adminPage(browser, baseURL);
    page = admin.page;
    close = () => admin.context.close();
  });
  test.afterAll(async () => {
    await close();
  });

  test("create a restaurant on the Menu plan: details page, public page 200 with 'coming soon', noindex", async ({
    browser,
    baseURL,
  }) => {
    await fillNewRestaurant(page, NAME, SLUG);
    await expect(page).toHaveURL(/\/admin\/tenants\/[0-9a-f-]{36}$/);
    detailsUrl = new URL(page.url()).pathname;
    const main = page.locator("main:visible");
    await expect(main.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
    await expect(main.getByText(`Current plan: Menu`)).toBeVisible();
    await expect(main.getByRole("region", { name: "Activity" })).toContainText(
      "Restaurant created",
    );

    const guest = await browser.newContext({ baseURL });
    const pub = await guest.newPage();
    const res = await pub.goto(`/r/${SLUG}`);
    expect(res?.status()).toBe(200);
    await expect(pub.locator("main")).toContainText("The menu is coming soon");
    await expect(pub.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await guest.close();
  });

  test("search by slug finds the new restaurant", async () => {
    await page.goto(`/admin?q=${encodeURIComponent(SLUG)}`);
    const card = page.locator("main:visible").getByRole("article").filter({ hasText: NAME });
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("No owner");
    // The form works too, not only the URL.
    await page.goto("/admin");
    await page.getByLabel("Search by name or slug").fill(SLUG);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`q=${SLUG}`));
    await expect(page.locator("main:visible").getByRole("article")).toHaveCount(1);
  });

  test("change the plan to Service: details show the plan and an audit row", async () => {
    await page.goto(detailsUrl);
    const main = page.locator("main:visible");
    await main.getByLabel("Change plan").selectOption({ label: "Service" });
    await main.getByRole("button", { name: "Save plan" }).click();
    await expect(
      main.getByRole("status").filter({ hasText: "Plan changed to Service." }),
    ).toBeVisible();
    await expect(main.getByText("Current plan: Service")).toBeVisible();
    const activity = main.getByRole("region", { name: "Activity" });
    await expect(activity.getByRole("listitem").filter({ hasText: "Plan changed" })).toHaveCount(1);
    // A reload shows the same, from the server.
    await page.reload();
    await expect(page.locator("main:visible").getByText("Current plan: Service")).toBeVisible();
  });

  test("an invite is listed Open (not sent) and the list says 'Invite open'", async () => {
    await page.goto(detailsUrl);
    const main = page.locator("main:visible");
    await main.getByLabel("Owner email").fill(INVITE_EMAIL);
    await main.getByRole("button", { name: "Invite owner" }).click();
    await expect(
      main.getByRole("status").filter({ hasText: `Invite stored for ${INVITE_EMAIL}.` }),
    ).toBeVisible();
    const invite = main.getByRole("list", { name: "Invites" }).getByRole("listitem");
    await expect(invite).toHaveCount(1);
    await expect(invite).toContainText(INVITE_EMAIL);
    await expect(invite).toContainText("Open, not sent yet");

    await page.goto(`/admin?q=${encodeURIComponent(SLUG)}`);
    await expect(
      page.locator("main:visible").getByRole("article").filter({ hasText: NAME }),
    ).toContainText("Invite open");
  });

  test("revoking the invite shows Revoked and the list says 'No owner'", async () => {
    await page.goto(detailsUrl);
    const main = page.locator("main:visible");
    await main.getByRole("button", { name: `Revoke invite for ${INVITE_EMAIL}` }).click();
    const invite = main.getByRole("list", { name: "Invites" }).getByRole("listitem");
    await expect(invite).toContainText("Revoked");
    await expect(invite).not.toContainText("Open, not sent yet");
    await expect(
      main.getByRole("button", { name: `Revoke invite for ${INVITE_EMAIL}` }),
    ).toHaveCount(0);

    await page.goto(`/admin?q=${encodeURIComponent(SLUG)}`);
    await expect(
      page.locator("main:visible").getByRole("article").filter({ hasText: NAME }),
    ).toContainText("No owner");
  });

  test("delete the restaurant through the admin action: it is gone from the list and its page", async () => {
    await page.goto(detailsUrl);
    const main = page.locator("main:visible");
    await main.getByRole("button", { name: "Delete restaurant" }).click();
    await main.getByRole("button", { name: "Yes, delete it" }).click();
    await expect(page).toHaveURL(/\/admin$/);

    await page.goto(`/admin?q=${encodeURIComponent(SLUG)}`);
    await expect(page.locator("main:visible").getByRole("article")).toHaveCount(0);
    await page.goto(detailsUrl);
    await expect(
      page.getByRole("heading", { level: 1, name: "Restaurant not found" }),
    ).toBeVisible();
    // Not asserted: the public page of a deleted restaurant. proxy.ts keeps a found slug for 30 s per
    // instance (lookupTenantId), so it can answer 200 for that long in production (reported as a defect).
  });
});

test.describe("onboarding refusals", () => {
  test.beforeEach(async ({ page }) => {
    await adminSignIn(page);
  });

  for (const slug of ["demo", "e2e-x"]) {
    test(`a reserved slug (${slug}) shows the slug_reserved message and creates nothing`, async ({
      page,
    }) => {
      await fillNewRestaurant(page, `Reserved ${slug}`, slug);
      await expect(page.getByText(MSG.reserved)).toBeVisible();
      await expect(page).toHaveURL(/\/admin\/tenants\/new$/);
    });
  }

  test("a taken slug (bistro) shows the slug_taken message", async ({ page }) => {
    await fillNewRestaurant(page, "Another Bistro", "bistro");
    await expect(page.getByText(MSG.taken)).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/tenants\/new$/);
  });

  test("deleting a non-empty restaurant shows tenant_not_empty and deletes nothing", async ({
    page,
  }) => {
    const details = `/admin/tenants/${FORMAT_TENANT_ID}`;
    await page.goto(details);
    const main = page.locator("main:visible");
    await main.getByRole("button", { name: "Delete restaurant" }).click();
    await main.getByRole("button", { name: "Yes, delete it" }).click();
    await expect(main.getByRole("alert").filter({ hasText: MSG.notEmpty })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${details}$`));

    await page.goto(`/admin?q=${FORMAT_SLUG}`);
    await expect(
      page.locator("main:visible").getByRole("article").filter({ hasText: "E2E Format" }),
    ).toHaveCount(1);
    expect((await page.goto(`/r/${FORMAT_SLUG}/menu`))?.status()).toBe(200);
  });
});

test.describe("onboarding gates", () => {
  test("an owner of another restaurant gets 403 on /admin/tenants/new", async ({ page }) => {
    await emailLogin(page, FORMAT_SLUG, OWNER_EMAIL, "path", /\/r\/e2e-format\/(pos|manage)/);
    const res = await page.goto("/admin/tenants/new");
    expect(res?.status()).toBe(403);
    await expect(page.getByRole("textbox", { name: "Slug", exact: true })).toHaveCount(0);
  });

  test("a signed-out visitor is sent to the login page from /admin/tenants/new", async ({
    page,
  }) => {
    await page.goto("/admin/tenants/new");
    await expect(page).toHaveURL(/\/admin\/login/);
  });
});
