import { expect } from "@playwright/test";
import { test } from "./support/test";
import { MANAGE_UNLOCK_TITLE, expectStatus, subdomain } from "./helpers";
import { Cleanup, serviceDb } from "./support/invites";
import {
  clientFor,
  createStaffTenant,
  loginAndUnlock,
  loginPos,
  refusal,
  type MemberSeed,
} from "./support/staff";
import {
  addCategory,
  addItem,
  createCategoryUi,
  menuAdminUrl,
  openManagePage,
  settingsUrl,
  setWeek,
  tab,
  WEEK_10_22,
} from "./support/manage-menu";

// Spec 006 AC 1, 4 (who, plan feature, manage token) for the Settings and Menu pages, and tenant isolation (AC 39).
test.describe.configure({ timeout: 90_000 });

const cleanup = new Cleanup();
test.afterAll(async () => {
  await cleanup.run();
});

const PAGES = ["/manage/settings", "/manage/menu"] as const;
const ALL: MemberSeed[] = [
  { key: "owner", role: "owner", name: "Olga Owner" },
  { key: "manager", role: "manager", name: "Mara Manager" },
  { key: "waiter", role: "waiter", name: "Wanda Waiter" },
  { key: "host", role: "host", name: "Hanna Host" },
  { key: "kitchen", role: "kitchen", name: "Kim Kitchen" },
];

test.describe("who may open Settings and Menu", () => {
  test("a waiter, a host and a kitchen member get 403 on both pages, with no form and no data", async ({
    browser,
    baseURL,
  }) => {
    const t = await createStaffTenant(cleanup, "full", ALL);
    const owner = await clientFor(t.user.owner!);
    const cat = await addCategory(owner, t, "Mains");
    await addItem(owner, t, cat, "Secretfish", 1234);
    for (const who of ["waiter", "host", "kitchen"]) {
      const ctx = await browser.newContext({ baseURL });
      const page = await ctx.newPage();
      await loginPos(page, t, who);
      for (const path of PAGES) {
        await expectStatus(page, `/r/${t.slug}${path}`, 403);
        await expect(page.getByRole("heading", { name: MANAGE_UNLOCK_TITLE })).toHaveCount(0);
        await expect(page.getByText("Secretfish")).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Save profile" })).toHaveCount(0);
      }
      // By subdomain the session is not shared: they are asked to log in, never served the page.
      await page.goto(`${subdomain(t.slug)}${PAGES[1]}`);
      await expect(page).toHaveURL(new RegExp(`${subdomain(t.slug)}/login`));
      // Around the page: the writers refuse them too.
      const client = await clientFor(t.user[who]!);
      expect(
        await refusal(client, "manage_upsert_category", {
          p_tenant_id: t.id,
          p_category_id: null,
          p_name: "Hacked",
          p_station: "kitchen",
        }),
      ).toMatchObject({ code: "42501" });
      expect(
        await refusal(client, "manage_replace_hours", { p_tenant_id: t.id, p_rows: [] }),
      ).toMatchObject({ code: "42501" });
      expect(
        await refusal(client, "manage_update_profile", {
          p_tenant_id: t.id,
          p_name: "Hacked",
          p_description: null,
          p_address: null,
          p_phone: null,
        }),
      ).toMatchObject({ code: "42501" });
      const cats = await serviceDb().from("menu_categories").select("name").eq("tenant_id", t.id);
      expect(cats.data).toEqual([{ name: "Mains" }]);
      await ctx.close();
    }
  });

  test("signed out: both pages redirect to the login", async ({ request }) => {
    for (const path of PAGES) {
      const res = await request.get(`/r/barul-vechi${path}`, { maxRedirects: 0 });
      expect(res.status(), path).toBe(307);
      expect(res.headers()["location"]).toMatch(/\/r\/barul-vechi\/login\?next=/);
    }
  });

  test("on the Menu plan an owner and a manager use both pages (menu_admin is in every plan)", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "menu", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
    ]);
    await openManagePage(page, t, "owner", settingsUrl(t), "Settings");
    await expect(page.getByRole("button", { name: "Save profile" })).toBeVisible();
    await page.goto(menuAdminUrl(t));
    await expect(page.getByRole("heading", { level: 1, name: "Menu", exact: true })).toBeVisible();
    await createCategoryUi(page, "Starters");
    await expect(tab(page, "Starters")).toBeVisible();
    // Also the navigation links: Settings and Menu are in the Admin navigation.
    const nav = page.getByRole("navigation", { name: "Admin" });
    await expect(nav.getByRole("link", { name: "Settings" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Menu" })).toBeVisible();
  });
});

test.describe("the manage token", () => {
  test("after 'Close now', a page that was still open cannot save settings or change the menu", async ({
    page,
    context,
  }) => {
    const t = await createStaffTenant(cleanup, "full", ALL);
    await openManagePage(page, t, "owner", menuAdminUrl(t), "Menu");
    // A second tab of the same browser closes Admin.
    const other = await context.newPage();
    await other.goto(`/r/${t.slug}/manage`);
    await other.getByRole("button", { name: "Close now" }).click();
    await expect(other.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE })).toBeVisible();

    // The first tab still shows the menu, but its action is refused by the server.
    await page.getByRole("button", { name: "New category" }).click();
    await page.getByRole("dialog").getByLabel("Category name").fill("Sneaky");
    await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText(
      "Admin locked. Reload the page and type your password.",
    );
    const cats = await serviceDb().from("menu_categories").select("name").eq("tenant_id", t.id);
    expect(cats.data).toEqual([]);

    // Reloading asks for the password; the pages show no data until it is typed.
    for (const path of PAGES) {
      await page.goto(`/r/${t.slug}${path}`);
      await expect(
        page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Save profile" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "New category" })).toHaveCount(0);
    }
  });

  test("leaving /manage for the POS revokes it: Settings asks for the password again", async ({
    page,
  }) => {
    const t = await createStaffTenant(cleanup, "full", ALL);
    await openManagePage(page, t, "manager", settingsUrl(t), "Settings");
    await page.goto(`/r/${t.slug}/pos`);
    await page.goto(settingsUrl(t));
    await expect(page.getByRole("heading", { level: 1, name: MANAGE_UNLOCK_TITLE })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save profile" })).toHaveCount(0);
    // And unlocking again works.
    await loginAndUnlock(page, t, "manager");
    await page.goto(settingsUrl(t));
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  });
});

test.describe("tenant isolation", () => {
  test("a manager of A cannot load or change B's settings and menu, by path, subdomain or function", async ({
    page,
  }) => {
    const a = await createStaffTenant(cleanup, "full", [
      { key: "owner", role: "owner", name: "Olga Owner" },
      { key: "manager", role: "manager", name: "Mara Manager" },
    ]);
    const b = await createStaffTenant(cleanup, "full", [
      { key: "owner", role: "owner", name: "Otto Owner" },
    ]);
    const bOwner = await clientFor(b.user.owner!);
    const bCat = await addCategory(bOwner, b, "B Mains");
    const bItem = await addItem(bOwner, b, bCat, "B Secretfish", 9900);
    await setWeek(bOwner, b, WEEK_10_22);
    await loginAndUnlock(page, a, "manager");

    // By path, with A's session and A's manage token in the browser.
    for (const path of PAGES) {
      await expectStatus(page, `/r/${b.slug}${path}`, 403);
      await expect(page.getByText("B Secretfish")).toHaveCount(0);
      await expect(page.getByRole("heading", { name: MANAGE_UNLOCK_TITLE })).toHaveCount(0);
    }
    // By subdomain: A's cookies are not B's host's, so B's host asks for a login.
    await page.goto(`${subdomain(b.slug)}/manage/menu`);
    await expect(page).toHaveURL(new RegExp(`${subdomain(b.slug)}/login`));
    // A's own subdomain does not serve B by path.
    await expectStatus(page, `${subdomain(a.slug)}/r/${b.slug}/manage/menu`, 404);

    // B's writers, called with A's manager session (also with A's ids mixed in).
    const mgr = await clientFor(a.user.manager!);
    const aOwner = await clientFor(a.user.owner!);
    const aCat = await addCategory(aOwner, a, "A Mains");
    const denied = { code: "42501" };
    expect(
      await refusal(mgr, "manage_upsert_category", {
        p_tenant_id: b.id,
        p_category_id: null,
        p_name: "Hacked",
        p_station: "kitchen",
      }),
    ).toMatchObject(denied);
    expect(
      await refusal(mgr, "manage_upsert_category", {
        p_tenant_id: b.id,
        p_category_id: bCat,
        p_name: "Renamed by A",
        p_station: "bar",
      }),
    ).toMatchObject(denied);
    expect(
      await refusal(mgr, "manage_delete_category", { p_tenant_id: b.id, p_category_id: bCat }),
    ).toMatchObject(denied);
    expect(
      await refusal(mgr, "manage_delete_item", { p_tenant_id: b.id, p_item_id: bItem }),
    ).toMatchObject(denied);
    expect(
      await refusal(mgr, "manage_upsert_item", {
        p_tenant_id: b.id,
        p_item_id: bItem,
        p_category_id: bCat,
        p_name: "Hacked",
        p_description: null,
        p_price_minor: 1,
        p_allergens: [],
        p_dietary: [],
        p_available: false,
        p_featured: true,
      }),
    ).toMatchObject(denied);
    expect(
      await refusal(mgr, "manage_replace_hours", { p_tenant_id: b.id, p_rows: [] }),
    ).toMatchObject(denied);
    expect(
      await refusal(mgr, "set_tenant_money_display", {
        p_tenant_id: b.id,
        p_symbol: "X",
        p_position: "prefix",
        p_space: false,
        p_decimal_separator: ",",
        p_thousands_separator: ".",
      }),
    ).toMatchObject(denied);
    // A's own tenant id with B's ids: refused or "not found", never a change in B.
    const crossItem = await mgr.rpc("manage_upsert_item", {
      p_tenant_id: a.id,
      p_item_id: bItem,
      p_category_id: aCat,
      p_name: "Cross",
      p_description: null,
      p_price_minor: 1,
      p_allergens: [],
      p_dietary: [],
      p_available: false,
      p_featured: true,
    });
    expect(crossItem.error).not.toBeNull();
    const crossMove = await mgr.rpc("manage_move_category", {
      p_tenant_id: a.id,
      p_category_id: bCat,
      p_to_index: 0,
    });
    expect(crossMove.error).not.toBeNull();

    // B is exactly as it was.
    const db = serviceDb();
    const cats = await db.from("menu_categories").select("name, station").eq("tenant_id", b.id);
    expect(cats.data).toEqual([{ name: "B Mains", station: "kitchen" }]);
    const items = await db
      .from("menu_items")
      .select("name, price_minor, available, featured, archived_at")
      .eq("tenant_id", b.id);
    expect(items.data).toEqual([
      {
        name: "B Secretfish",
        price_minor: 9900,
        available: true,
        featured: false,
        archived_at: null,
      },
    ]);
    const hours = await db.from("opening_hours").select("id").eq("tenant_id", b.id);
    expect(hours.data).toHaveLength(7);
    const tenant = await db.from("tenants").select("currency_symbol").eq("id", b.id).single();
    expect(tenant.data?.currency_symbol).toBe("lei");
    // And A's menu was not touched by those calls either.
    const aCats = await db.from("menu_categories").select("name").eq("tenant_id", a.id);
    expect(aCats.data).toEqual([{ name: "A Mains" }]);
  });
});
