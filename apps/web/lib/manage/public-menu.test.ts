import { beforeEach, describe, expect, it, vi } from "vitest";

const FORMAT = {
  currency: "RON",
  currency_symbol: "lei",
  symbol_position: "suffix",
  symbol_space: true,
  decimal_separator: ",",
  thousands_separator: ".",
};
const TENANT = { id: "11111111-1111-4111-8111-111111111111", slug: "bistro", format: FORMAT };
const I1 = "33333333-3333-4333-8333-333333333331";
const I2 = "33333333-3333-4333-8333-333333333332";
const C1 = "22222222-2222-4222-8222-222222222221";

const m = vi.hoisted(() => ({
  requireManage: vi.fn(),
  rpc: vi.fn(),
  updateTag: vi.fn(),
  loadMenuAdminPage: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("@/lib/auth/require-manage", () => ({ requireManage: m.requireManage }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: (n: string, a: unknown) => m.rpc(n, a) }),
}));
vi.mock("./menu", () => ({ loadMenuAdminPage: m.loadMenuAdminPage }));

import { loadPublicMenuAdminPage, publishPublicPageMenu } from "./public-menu";

const dish = (id: string, extra = {}) => ({
  id,
  name: "Dish",
  description: null,
  price_minor: 4200,
  currency: "RON",
  allergens: [],
  dietary: [],
  featured: false,
  available: true,
  category_id: C1,
  ...extra,
});
const view = (items = [dish(I1)]) => ({
  shown: true,
  title: "Ours",
  updated_at: "2027-01-09T10:00:00+00:00",
  items,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.requireManage.mockResolvedValue({
    ok: true,
    data: { tenant: TENANT, user: { id: "u" }, role: "manager" },
  });
  m.rpc.mockResolvedValue({ data: view(), error: null });
});

const db = (code: string, details = "") => ({ data: null, error: { code, details, message: "x" } });

describe("publishPublicPageMenu", () => {
  it("guards with menu_admin, takes the tenant from the route and sends one definer call", async () => {
    const res = await publishPublicPageMenu("bistro", {
      shown: true,
      title: "  Ours ",
      item_ids: [I1, I2],
    });
    expect(m.requireManage).toHaveBeenCalledWith("bistro", "menu_admin");
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("manage_publish_public_page_menu", {
      p_tenant_id: TENANT.id,
      p_shown: true,
      p_title: "Ours",
      p_item_ids: [I1, I2],
    });
    expect(res).toEqual({ ok: true, data: view() });
  });

  it("sends a blank title as null and drops the menu tag", async () => {
    await publishPublicPageMenu("bistro", { shown: false, title: "   ", item_ids: [] });
    expect(m.rpc.mock.calls[0]![1]).toMatchObject({ p_title: null, p_shown: false });
    expect(m.updateTag).toHaveBeenCalledWith(`tenant:${TENANT.id}:menu`);
    expect(m.updateTag).toHaveBeenCalledTimes(1);
  });

  it("ignores a tenant id sent by the client", async () => {
    await publishPublicPageMenu("bistro", {
      shown: true,
      title: null,
      item_ids: [],
      tenant_id: "99999999-9999-4999-8999-999999999999",
    });
    expect(m.rpc.mock.calls[0]![1]).toMatchObject({ p_tenant_id: TENANT.id });
  });

  it("refuses a fifth dish, a long title and a duplicate before the database", async () => {
    const five = ["1", "2", "3", "4", "5"].map((n) => `33333333-3333-4333-8333-33333333333${n}`);
    expect(
      await publishPublicPageMenu("bistro", { shown: true, title: null, item_ids: five }),
    ).toEqual({
      ok: false,
      error: "invalid_input",
      detail: "item_ids",
    });
    expect(
      await publishPublicPageMenu("bistro", { shown: true, title: "x".repeat(31), item_ids: [] }),
    ).toEqual({ ok: false, error: "invalid_input", detail: "title" });
    expect(
      await publishPublicPageMenu("bistro", { shown: true, title: null, item_ids: [I1, I1] }),
    ).toMatchObject({ ok: false, error: "invalid_input" });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("returns the guard failure without a call", async () => {
    m.requireManage.mockResolvedValue({ ok: false, error: "reauth_required" });
    expect(
      await publishPublicPageMenu("bistro", { shown: true, title: null, item_ids: [] }),
    ).toEqual({
      ok: false,
      error: "reauth_required",
    });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it.each([
    [db("MG009", "item_ids"), "too_many_public_items"],
    [db("MG010", "item_ids"), "not_found"],
    [db("MG017", "reauth"), "reauth_required"],
    [db("42501"), "forbidden"],
    [db("PL001"), "not_in_plan"],
  ])("maps %j to %s and drops no tag", async (failure, error) => {
    m.rpc.mockResolvedValue(failure);
    const res = await publishPublicPageMenu("bistro", { shown: true, title: null, item_ids: [I1] });
    expect(res).toMatchObject({ ok: false, error });
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("reports a malformed answer as unavailable, after dropping the tag (the write committed)", async () => {
    m.rpc.mockResolvedValue({ data: { nope: 1 }, error: null });
    expect(
      await publishPublicPageMenu("bistro", { shown: true, title: null, item_ids: [] }),
    ).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(m.updateTag).toHaveBeenCalledTimes(1);
  });
});

describe("loadPublicMenuAdminPage", () => {
  const menuData = { tenant: TENANT, items: [], categories: [], total: 0 };
  beforeEach(() => m.loadMenuAdminPage.mockResolvedValue({ ok: true, data: menuData }));

  it("guards the page for /manage/menu/public and adds the published view", async () => {
    const res = await loadPublicMenuAdminPage("bistro");
    expect(m.loadMenuAdminPage).toHaveBeenCalledWith("bistro", "/manage/menu/public");
    expect(m.rpc).toHaveBeenCalledWith("manage_get_public_page_menu", { p_tenant_id: TENANT.id });
    expect(res).toEqual({ ok: true, data: { ...menuData, view: view() } });
  });

  it("fails the load when the menu load fails, the read fails or the answer is malformed", async () => {
    m.loadMenuAdminPage.mockResolvedValue({ ok: false, error: "unavailable" });
    expect(await loadPublicMenuAdminPage("bistro")).toEqual({ ok: false, error: "unavailable" });
    m.loadMenuAdminPage.mockResolvedValue({ ok: true, data: menuData });
    m.rpc.mockResolvedValue(db("XX000"));
    expect(await loadPublicMenuAdminPage("bistro")).toEqual({ ok: false, error: "unavailable" });
    m.rpc.mockResolvedValue({ data: { shown: "yes" }, error: null });
    expect(await loadPublicMenuAdminPage("bistro")).toEqual({ ok: false, error: "unavailable" });
  });
});
