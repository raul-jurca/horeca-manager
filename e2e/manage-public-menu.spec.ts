import { expect, test, type Page } from "@playwright/test";
import { Cleanup, serviceDb } from "./support/invites";
import { clientFor, loginPos, openManageSession, refusal, type StaffTenant } from "./support/staff";
import {
  addCategory,
  addItem,
  dialog,
  menuAdminUrl,
  openManagePage,
  openOrderWith,
  publicUrl,
  settingsUrl,
  tenantWith,
} from "./support/manage-menu";
import { expectStatus } from "./helpers";

// Spec 006 AC 13a-13b (criteria 1-9, 11, 12 read-only and the role refusals of 10): the menu section of the public
// page, from the screen /manage/menu/public to the public page. Every test builds its own restaurant (run-<id>).
test.describe.configure({ timeout: 120_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const MEMBERS = [
  { key: "owner", role: "owner", name: "Olga Owner" },
  { key: "manager", role: "manager", name: "Mara Manager" },
  { key: "waiter", role: "waiter", name: "Wanda Waiter" },
  { key: "host", role: "host", name: "Hana Host" },
  { key: "kitchen", role: "kitchen", name: "Kim Kitchen" },
] as const;

const adminUrl = (t: Pick<StaffTenant, "slug">) => `/r/${t.slug}/manage/menu/public`;

type Dishes = Record<string, string>;

/** Starters (Burrata, Tiramisu), Mains (Carbonara, Rață cu mere, Gnocchi): name -> id. */
async function seedDishes(t: StaffTenant): Promise<Dishes> {
  const owner = await clientFor(t.user.owner!);
  const starters = await addCategory(owner, t, "Starters");
  const mains = await addCategory(owner, t, "Mains");
  return {
    Burrata: await addItem(owner, t, starters, "Burrata", 1200),
    Tiramisu: await addItem(owner, t, starters, "Tiramisu", 2100),
    Carbonara: await addItem(owner, t, mains, "Carbonara", 3400),
    "Rață cu mere": await addItem(owner, t, mains, "Rață cu mere", 5400),
    Gnocchi: await addItem(owner, t, mains, "Gnocchi", 2800),
  };
}

/** Publish through the definer as the owner (a state to start from). */
async function publishDb(
  t: StaffTenant,
  ids: string[],
  opts: { shown?: boolean; title?: string | null } = {},
) {
  const owner = await openManageSession(await clientFor(t.user.owner!), t.id);
  const res = await owner.rpc("manage_publish_public_page_menu", {
    p_tenant_id: t.id,
    p_shown: opts.shown ?? true,
    p_title: opts.title ?? null,
    p_item_ids: ids,
  });
  if (res.error) throw new Error(`publish: ${res.error.message}`);
}

// ------------------------------------------------------------------ the admin screen
const picked = (page: Page) => page.getByRole("region", { name: "On the public page" });
const pickedNames = (page: Page) =>
  picked(page).locator("ol > li span.font-semibold").allInnerTexts();
const addList = (page: Page) => page.getByRole("region", { name: "Add from the menu" });
const statusLine = (page: Page, text: string) =>
  page.getByRole("status").filter({ hasText: text }).first();
const addDish = (page: Page, name: string) =>
  page.getByRole("button", { name: `Add to the page: ${name}` }).click();
const sidebarLink = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("link", { name, exact: true }).first();
const publishButton = (page: Page) => page.getByRole("button", { name: /^Publish(ed)?$/ });

async function publishUi(page: Page) {
  await publishButton(page).click();
  await expect(page.getByText("Published. Guests see it now.")).toBeVisible();
  await expect(statusLine(page, "Published on the page")).toBeVisible();
}

// ------------------------------------------------------------------ the public page
/** The dishes of the section of the public page, in order, and the section itself. */
const section = (page: Page, title = "From the menu") => page.getByRole("region", { name: title });
const publicDishes = (page: Page, title?: string) =>
  section(page, title).locator("li span.font-semibold").allInnerTexts();
const seeTheMenu = (page: Page) => page.getByRole("link", { name: "See the menu" });
const noSection = (page: Page) => page.locator("#menu-highlights-title");

async function openPublic(page: Page, t: Pick<StaffTenant, "slug">) {
  await page.goto(publicUrl(t));
  await expect(seeTheMenu(page)).toBeVisible();
}

test.describe("publish and order", () => {
  test("pick four in order, a fifth is refused (UI and MG009), publish, move up, publish: the public page follows", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    const d = await seedDishes(t);
    await openPublic(page, t); // prime the cache: no section yet
    await expect(noSection(page)).toHaveCount(0);

    await openManagePage(page, t, "owner", adminUrl(t), "Menu");
    await expect(
      page.getByText("No dish picked. Add from the list below, at most four."),
    ).toBeVisible();
    await expect(page.getByText("0 of 4", { exact: true })).toBeVisible();
    await expect(publishButton(page)).toBeDisabled();

    for (const name of ["Burrata", "Rață cu mere", "Carbonara", "Tiramisu"])
      await addDish(page, name);
    expect(await pickedNames(page)).toEqual(["Burrata", "Rață cu mere", "Carbonara", "Tiramisu"]);
    await expect(page.getByText("4 of 4", { exact: true })).toBeVisible();
    // DEFECT D1: a restaurant with no stored section opens the screen with the switch Off, so the first publish hides
    // it (see the fixme test below). Switch it on here so the rest of the flow is tested.
    await page.getByRole("switch", { name: "Show the section on the page" }).setChecked(true);
    await expect(statusLine(page, "Unpublished changes")).toBeVisible();
    // A picked dish leaves the add list; the fifth is refused by the screen.
    await expect(addList(page).getByRole("listitem")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Add to the page: Gnocchi" })).toBeDisabled();
    await expect(
      page.getByText("Four dishes are already on the page. Remove one to add another."),
    ).toBeVisible();
    // The first can't move up, the last can't move down.
    await expect(page.getByRole("button", { name: "Move up: Burrata" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Move down: Tiramisu" })).toBeDisabled();

    // ... and by the database.
    const owner = await clientFor(t.user.owner!);
    const r = await refusal(owner, "manage_publish_public_page_menu", {
      p_tenant_id: t.id,
      p_shown: true,
      p_title: null,
      p_item_ids: Object.values(d), // five ids
    });
    expect(r.code).toBe("MG009");

    await publishUi(page);
    await openPublic(page, t);
    expect(await publicDishes(page)).toEqual(["Burrata", "Rață cu mere", "Carbonara", "Tiramisu"]);
    await expect(page.locator("#menu-highlights-title")).toHaveText("From the menu");

    // Move Tiramisu up one place and publish.
    await page.goto(adminUrl(t));
    await expect(page.getByRole("heading", { level: 1, name: "Menu", exact: true })).toBeVisible();
    expect(await pickedNames(page)).toEqual(["Burrata", "Rață cu mere", "Carbonara", "Tiramisu"]);
    await page.getByRole("button", { name: "Move up: Tiramisu" }).click();
    expect(await pickedNames(page)).toEqual(["Burrata", "Rață cu mere", "Tiramisu", "Carbonara"]);
    await publishUi(page);
    await openPublic(page, t);
    expect(await publicDishes(page)).toEqual(["Burrata", "Rață cu mere", "Tiramisu", "Carbonara"]);
  });

  // DEFECT D1 (reported to the tech lead): no row in public_page_menu -> manage_get_public_page_menu answers
  // shown=false, so the screen opens with "Show the section" Off and a first publish of picked dishes stores
  // shown=false: guests see nothing (criterion 1 says the page shows the section).
  test.fixme("a first publish of picked dishes shows the section without touching the switch", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    await seedDishes(t);
    await openManagePage(page, t, "owner", adminUrl(t), "Menu");
    await addDish(page, "Burrata");
    await publishUi(page);
    await openPublic(page, t);
    await expect(section(page)).toBeVisible();
  });

  test("the admin read after a reload keeps the published order, and Remove takes a dish out", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    const d = await seedDishes(t);
    await publishDb(t, [d.Gnocchi!, d.Burrata!, d.Carbonara!]);
    await openManagePage(page, t, "manager", adminUrl(t), "Menu");
    expect(await pickedNames(page)).toEqual(["Gnocchi", "Burrata", "Carbonara"]);
    await page.getByRole("button", { name: "Remove from the page: Burrata" }).click();
    expect(await pickedNames(page)).toEqual(["Gnocchi", "Carbonara"]);
    await expect(page.getByText("2 of 4", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add to the page: Burrata" })).toBeVisible();
    await publishUi(page);
    await openPublic(page, t);
    expect(await publicDishes(page)).toEqual(["Gnocchi", "Carbonara"]);
  });
});

test.describe("title and visibility", () => {
  test("a title is published, a blank one shows 'From the menu', over 30 characters is refused", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    const d = await seedDishes(t);
    await publishDb(t, [d.Burrata!]);
    await openManagePage(page, t, "owner", adminUrl(t), "Menu");

    const title = page.getByLabel("Section title");
    await title.fill("Our recommendations");
    await publishUi(page);
    await openPublic(page, t);
    await expect(section(page, "Our recommendations")).toBeVisible();
    await expect(page.locator("#menu-highlights-title")).toHaveText("Our recommendations");

    await page.goto(adminUrl(t));
    await title.fill("   ");
    await publishUi(page);
    await openPublic(page, t);
    await expect(page.locator("#menu-highlights-title")).toHaveText("From the menu");

    // 31 characters: the field stops at 30 (maxlength), so a longer title cannot be sent from the screen ...
    await page.goto(adminUrl(t));
    await title.fill("x".repeat(31));
    await expect(title).toHaveValue("x".repeat(30));
    // ... and by the database.
    const owner = await clientFor(t.user.owner!);
    const r = await refusal(owner, "manage_publish_public_page_menu", {
      p_tenant_id: t.id,
      p_shown: true,
      p_title: "x".repeat(31),
      p_item_ids: [d.Burrata!],
    });
    expect(r.code).toBe("22023");
    // Exactly 30 is fine.
    await title.fill("y".repeat(30));
    await expect(publishButton(page)).toBeEnabled();
  });

  test("the section switched off: no section on the page, 'See the menu' stays", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    const d = await seedDishes(t);
    await publishDb(t, [d.Burrata!, d.Tiramisu!], { title: "Hidden soon" });
    await openPublic(page, t);
    await expect(section(page, "Hidden soon")).toBeVisible();

    await openManagePage(page, t, "owner", adminUrl(t), "Menu");
    const toggle = page.getByRole("switch", { name: "Show the section on the page" });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(
      page.getByText('The section is hidden. The page keeps only the "See the menu" button.'),
    ).toBeVisible();
    await publishUi(page);

    await openPublic(page, t);
    await expect(noSection(page)).toHaveCount(0);
    await expect(page.getByText("Hidden soon")).toHaveCount(0);
    await expect(seeTheMenu(page)).toHaveAttribute("href", `/r/${t.slug}/menu`);
  });
});

test.describe("availability and archiving", () => {
  test("a waiter marks a picked dish sold out: the page hides it, the admin says why, it returns with no publish", async ({
    page,
    browser,
    baseURL,
  }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    const d = await seedDishes(t);
    await publishDb(t, [d.Burrata!, d.Carbonara!, d.Tiramisu!]);
    await openPublic(page, t);
    expect(await publicDishes(page)).toEqual(["Burrata", "Carbonara", "Tiramisu"]);

    await openOrderWith(t, []);
    const waiterCtx = await browser.newContext({ baseURL });
    const waiter = await waiterCtx.newPage();
    await loginPos(waiter, t, "waiter");
    await waiter.goto(`/r/${t.slug}/pos/tables/${t.tableId}`);
    await waiter.getByRole("button", { name: "Mark sold out: Carbonara" }).click();
    await expect(waiter.getByRole("button", { name: "Mark available: Carbonara" })).toBeVisible();

    await openPublic(page, t);
    expect(await publicDishes(page)).toEqual(["Burrata", "Tiramisu"]);

    const admin = await browser.newContext({ baseURL });
    const adminPage = await admin.newPage();
    await openManagePage(adminPage, t, "owner", adminUrl(t), "Menu");
    const row = picked(adminPage).getByRole("listitem").filter({ hasText: "Carbonara" });
    await expect(row).toContainText("Unavailable today. Not shown until it is back.");
    expect(await pickedNames(adminPage)).toEqual(["Burrata", "Carbonara", "Tiramisu"]);
    await expect(adminPage.getByText("3 of 4", { exact: true })).toBeVisible();

    // Back: no new publish, the dish returns to its place.
    await waiter.getByRole("button", { name: "Mark available: Carbonara" }).click();
    await expect(waiter.getByRole("button", { name: "Mark sold out: Carbonara" })).toBeVisible();
    await openPublic(page, t);
    expect(await publicDishes(page)).toEqual(["Burrata", "Carbonara", "Tiramisu"]);
    await adminPage.reload();
    await expect(
      picked(adminPage).getByText("Unavailable today. Not shown until it is back."),
    ).toHaveCount(0);
    await waiterCtx.close();
    await admin.close();
  });

  test("an unavailable dish can still be added and is marked in the add list", async ({ page }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    await addItem(owner, t, cat, "Soldfish", 999, { available: false });
    await openManagePage(page, t, "owner", adminUrl(t), "Menu");
    await expect(addList(page).getByRole("listitem").filter({ hasText: "Soldfish" })).toContainText(
      "unavailable today",
    );
    await addDish(page, "Soldfish");
    expect(await pickedNames(page)).toEqual(["Soldfish"]);
    await expect(
      picked(page).getByText("Unavailable today. Not shown until it is back."),
    ).toBeVisible();
  });

  test("every picked dish unavailable, or none picked: no section on the page", async ({
    page,
    browser,
    baseURL,
  }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    const d = await seedDishes(t);
    await publishDb(t, [d.Burrata!, d.Tiramisu!]);
    await openPublic(page, t);
    expect(await publicDishes(page)).toEqual(["Burrata", "Tiramisu"]);

    await openOrderWith(t, []);
    const waiterCtx = await browser.newContext({ baseURL });
    const waiter = await waiterCtx.newPage();
    await loginPos(waiter, t, "waiter");
    await waiter.goto(`/r/${t.slug}/pos/tables/${t.tableId}`);
    for (const name of ["Burrata", "Tiramisu"]) {
      await waiter.getByRole("button", { name: `Mark sold out: ${name}` }).click();
      await expect(waiter.getByRole("button", { name: `Mark available: ${name}` })).toBeVisible();
    }
    await openPublic(page, t);
    await expect(noSection(page)).toHaveCount(0);
    await waiterCtx.close();

    // The admin preview says why.
    await openManagePage(page, t, "owner", adminUrl(t), "Menu");
    await expect(
      page.getByText("The picked dishes are unavailable today, so the section does not appear."),
    ).toBeVisible();

    // None picked: remove both and publish.
    await page.getByRole("button", { name: "Remove from the page: Burrata" }).click();
    await page.getByRole("button", { name: "Remove from the page: Tiramisu" }).click();
    await expect(page.getByText("Pick at least one dish for the section to appear.")).toBeVisible();
    await publishUi(page);
    await openPublic(page, t);
    await expect(noSection(page)).toHaveCount(0);
  });

  test("a picked dish deleted or archived leaves the list, and the page shows the rest", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    const d = await seedDishes(t);
    await publishDb(t, [d.Burrata!, d.Carbonara!, d.Tiramisu!]);
    await openOrderWith(t, [d.Carbonara!]); // Carbonara was ordered: deleting it archives it
    await openPublic(page, t);
    expect(await publicDishes(page)).toEqual(["Burrata", "Carbonara", "Tiramisu"]);

    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    for (const [name, done] of [
      ["Tiramisu", "Deleted: Tiramisu."],
      ["Carbonara", "Archived (it was ordered before): Carbonara."],
    ] as const) {
      await page.getByRole("button", { name: `Edit ${name}` }).click();
      await dialog(page).getByRole("button", { name: "Delete item" }).click();
      await dialog(page).getByRole("button", { name: "Delete", exact: true }).click();
      await expect(page.getByRole("status").filter({ hasText: done })).toBeVisible();
    }

    await openPublic(page, t);
    expect(await publicDishes(page)).toEqual(["Burrata"]);

    await page.goto(adminUrl(t));
    await expect(page.getByRole("heading", { level: 1, name: "Menu", exact: true })).toBeVisible();
    expect(await pickedNames(page)).toEqual(["Burrata"]);
    await expect(page.getByText("1 of 4", { exact: true })).toBeVisible();
    // The gone dishes are not in the add list either.
    await expect(
      addList(page)
        .getByRole("listitem")
        .filter({ hasText: /Tiramisu|Carbonara/ }),
    ).toHaveCount(0);
    // The next publish works with the vanished ids out of the way.
    await addDish(page, "Gnocchi");
    await publishUi(page);
    await openPublic(page, t);
    expect(await publicDishes(page)).toEqual(["Burrata", "Gnocchi"]);
  });
});

test.describe("draft, discard, leave", () => {
  test("unpublished changes are not live; Discard restores the published section on the screen", async ({
    page,
    browser,
    baseURL,
  }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    const d = await seedDishes(t);
    await publishDb(t, [d.Burrata!, d.Tiramisu!], { title: "Published title" });
    await openManagePage(page, t, "owner", adminUrl(t), "Menu");
    await expect(statusLine(page, "Published on the page")).toBeVisible();
    await expect(page.getByRole("button", { name: "Discard" })).toBeDisabled();

    await addDish(page, "Gnocchi");
    await page.getByRole("button", { name: "Remove from the page: Burrata" }).click();
    await page.getByLabel("Section title").fill("Draft title");
    await page.getByRole("switch", { name: "Show the section on the page" }).click();
    await expect(statusLine(page, "Unpublished changes")).toBeVisible();

    // A guest still sees the last published section.
    const guestCtx = await browser.newContext({ baseURL });
    const guest = await guestCtx.newPage();
    await openPublic(guest, t);
    expect(await publicDishes(guest, "Published title")).toEqual(["Burrata", "Tiramisu"]);
    await expect(guest.getByText("Draft title")).toHaveCount(0);
    await guestCtx.close();

    await page.getByRole("button", { name: "Discard" }).click();
    await expect(page.getByText("Changes discarded.")).toBeVisible();
    expect(await pickedNames(page)).toEqual(["Burrata", "Tiramisu"]);
    await expect(page.getByLabel("Section title")).toHaveValue("Published title");
    await expect(page.getByRole("switch", { name: "Show the section on the page" })).toBeChecked();
    await expect(statusLine(page, "Published on the page")).toBeVisible();
    await expect(publishButton(page)).toBeDisabled();
  });

  test("leaving by an in-app link with unpublished changes asks first: Stay keeps the draft, Leave goes", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    await seedDishes(t);
    await openManagePage(page, t, "owner", adminUrl(t), "Menu");

    // Clean: no question.
    await sidebarLink(page, "Settings").click();
    await page.waitForURL(`**${settingsUrl(t)}`);
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: "Menu", exact: true })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);

    await addDish(page, "Burrata");
    await sidebarLink(page, "Settings").click();
    const ask = dialog(page);
    await expect(ask).toContainText("You have unpublished changes. Leave without publishing?");
    await ask.getByRole("button", { name: "Stay" }).click();
    await expect(ask).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${adminUrl(t)}$`));
    expect(await pickedNames(page)).toEqual(["Burrata"]);

    await sidebarLink(page, "Settings").click();
    await dialog(page).getByRole("button", { name: "Leave" }).click();
    await page.waitForURL(`**${settingsUrl(t)}`);
    // Nothing was stored (Q17): coming back shows the published (empty) section.
    await page.goto(adminUrl(t));
    await expect(
      page.getByText("No dish picked. Add from the list below, at most four."),
    ).toBeVisible();
  });

  // DEFECT (reported to the tech lead): MenuTabs links are "/manage/menu" and "/manage/menu/public", without the
  // /r/<slug> prefix that ManageShell adds with tenantHref, so in path mode they leave the tenant (404).
  test.fixme("the Products / Public page tabs stay inside the restaurant in path mode", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    await openManagePage(page, t, "owner", adminUrl(t), "Menu");
    await expect(page.getByRole("link", { name: "Products", exact: true })).toHaveAttribute(
      "href",
      menuAdminUrl(t),
    );
    await page.getByRole("link", { name: "Products", exact: true }).click();
    await page.waitForURL(`**${menuAdminUrl(t)}`);
    await expect(page.getByRole("heading", { level: 1, name: "Menu", exact: true })).toBeVisible();
  });
});

test.describe("search and prices", () => {
  test("the add list searches by name or category, ignoring accents", async ({ page }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    await seedDishes(t);
    await openManagePage(page, t, "owner", adminUrl(t), "Menu");
    const search = page.getByLabel("Search the menu");
    const names = () => addList(page).locator("li p.font-medium").first();
    await search.fill("rata c");
    await expect(addList(page).getByRole("listitem")).toHaveCount(1);
    await expect(names()).toHaveText("Rață cu mere");
    await search.fill("RATA C");
    await expect(addList(page).getByRole("listitem")).toHaveCount(1);
    await search.fill("rata"); // also "Burrata": a substring match
    await expect(addList(page).getByRole("listitem")).toHaveCount(2);
    await search.fill("mains");
    await expect(addList(page).getByRole("listitem")).toHaveCount(3);
    await search.fill("zzz");
    await expect(page.getByText('No product matches "zzz".')).toBeVisible();
    await search.fill("");
    await expect(addList(page).getByRole("listitem")).toHaveCount(5);
    // Picking clears the search and takes the dish out of the add list.
    await search.fill("rata c");
    await addDish(page, "Rață cu mere");
    await expect(search).toHaveValue("");
    await expect(addList(page).getByRole("listitem")).toHaveCount(4);
  });

  test("when every product is picked the add list says so", async ({ page }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    await addItem(owner, t, cat, "Only dish", 1000);
    await openManagePage(page, t, "owner", adminUrl(t), "Menu");
    await addDish(page, "Only dish");
    await expect(page.getByText("Every product is already on the page.")).toBeVisible();
  });

  test("prices use the restaurant's format, on the page, in the list and in the preview; a new format shows after saving it", async ({
    page,
  }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    const big = await addItem(owner, t, cat, "Bigfish", 123450);
    await publishDb(t, [big]);
    await openPublic(page, t);
    await expect(section(page)).toContainText(/1\.234,50\slei/);

    await openManagePage(page, t, "owner", adminUrl(t), "Menu");
    await expect(picked(page)).toContainText(/1\.234,50\slei/);
    await expect(page.getByRole("region", { name: "Preview" })).toContainText(/1\.234,50\slei/);

    await page.goto(settingsUrl(t));
    await page.getByLabel("Currency symbol").fill("€");
    await page.getByLabel("Symbol position").selectOption({ label: "Before the amount" });
    await page.getByLabel("Decimal separator").selectOption({ label: "Dot ( . )" });
    await page.getByLabel("Thousands separator").selectOption({ label: "Comma ( , )" });
    await page.getByRole("button", { name: "Save format" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Amount format saved." }),
    ).toBeVisible();

    await openPublic(page, t);
    await expect(section(page)).toContainText(/€\s1,234\.50/);
    await expect(section(page)).not.toContainText("lei");
    await page.goto(adminUrl(t));
    await expect(picked(page)).toContainText(/€\s1,234\.50/);
  });
});

test.describe("who may use the screen", () => {
  for (const who of ["waiter", "host", "kitchen"] as const) {
    test(`a ${who} gets 403 on /manage/menu/public and cannot read or publish`, async ({
      page,
    }) => {
      const t = await tenantWith(cleanup, "full", [...MEMBERS]);
      const d = await seedDishes(t);
      await loginPos(page, t, who);
      await expectStatus(page, adminUrl(t), 403);
      await expect(page.getByLabel("Section title")).toHaveCount(0);
      const c = await clientFor(t.user[who]!);
      const read = await refusal(c, "manage_get_public_page_menu", { p_tenant_id: t.id });
      expect(read.code).toBe("42501");
      const w = await refusal(c, "manage_publish_public_page_menu", {
        p_tenant_id: t.id,
        p_shown: true,
        p_title: "Mine",
        p_item_ids: [d.Burrata!],
      });
      expect(w.code).toBe("42501");
      const row = await serviceDb()
        .from("public_page_menu")
        .select("tenant_id")
        .eq("tenant_id", t.id);
      expect(row.data).toEqual([]);
    });
  }

  test("a manager of restaurant A cannot read or publish for restaurant B, by URL or by call", async ({
    page,
  }) => {
    const a = await tenantWith(cleanup, "full", [...MEMBERS]);
    const b = await tenantWith(cleanup, "full", [...MEMBERS]);
    const db = await seedDishes(b);
    await openManagePage(page, a, "manager", adminUrl(a), "Menu");
    await expectStatus(page, adminUrl(b), 403);
    await expect(page.getByLabel("Section title")).toHaveCount(0);

    const mgr = await clientFor(a.user.manager!);
    for (const [fn, args] of [
      ["manage_get_public_page_menu", { p_tenant_id: b.id }],
      [
        "manage_publish_public_page_menu",
        { p_tenant_id: b.id, p_shown: true, p_title: "Hacked", p_item_ids: [db.Burrata!] },
      ],
    ] as const) {
      expect((await refusal(mgr, fn, args)).code).toBe("42501");
    }
    // Publishing at A with B's item id is refused too (the ids must be the tenant's own).
    const own = await refusal(mgr, "manage_publish_public_page_menu", {
      p_tenant_id: a.id,
      p_shown: true,
      p_title: null,
      p_item_ids: [db.Burrata!],
    });
    expect(own.code).toBe("MG010");
    const rows = await serviceDb()
      .from("public_page_menu")
      .select("tenant_id")
      .in("tenant_id", [a.id, b.id]);
    expect(rows.data).toEqual([]);
  });

  test("publishing without the manage session is refused (MG017)", async ({}) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    const d = await seedDishes(t);
    const owner = await clientFor(t.user.owner!);
    const res = await owner.rpc("manage_publish_public_page_menu", {
      p_tenant_id: t.id,
      p_shown: true,
      p_title: null,
      p_item_ids: [d.Burrata!],
    });
    expect(res.error?.code).toBe("MG017");
    const get = await owner.rpc("manage_get_public_page_menu", { p_tenant_id: t.id });
    expect(get.error?.code).toBe("MG017");
  });

  test("a guest cannot reach /pos or /manage/menu/public", async ({ page }) => {
    const t = await tenantWith(cleanup, "full", [...MEMBERS]);
    await page.goto(adminUrl(t));
    await expect(page).toHaveURL(/\/login/);
    await page.goto(`/r/${t.slug}/pos`);
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("the demo restaurant (read only)", () => {
  test("the bistro's public page shows its seeded section, in order", async ({ page }) => {
    await page.goto("/r/bistro");
    await expect(seeTheMenu(page)).toBeVisible();
    await expect(section(page, "Our recommendations")).toBeVisible();
    expect(await publicDishes(page, "Our recommendations")).toEqual([
      "Ciorbă de burtă",
      "Sarmale cu mămăligă",
      "Mici cu muștar",
      "Papanași",
    ]);
  });
});
