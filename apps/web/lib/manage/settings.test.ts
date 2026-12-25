import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "bistro",
  name: "Bistro",
  is_demo: false,
};
const OTHER = "99999999-9999-4999-8999-999999999999";
const USER = "55555555-5555-4555-8555-555555555555";

const m = vi.hoisted(() => ({
  requireManage: vi.fn(),
  requireManagePage: vi.fn(),
  rpc: vi.fn(),
  tables: {} as Record<string, { data: unknown; error: unknown }>,
  profileCalls: [] as unknown[],
  profile: { data: null, error: null } as { data: unknown; error: unknown },
  updateTag: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("@/lib/auth/require-manage", () => ({
  requireManage: m.requireManage,
  requireManagePage: m.requireManagePage,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (name: string, args: unknown) =>
      name === "manage_get_profile"
        ? (m.profileCalls.push(args), Promise.resolve(m.profile))
        : m.rpc(name, args),
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.order = () => chain;
      chain.maybeSingle = () => Promise.resolve(m.tables[table]);
      chain.then = (resolve: (v: unknown) => unknown) => resolve(m.tables[table]);
      return chain;
    },
  }),
}));

import { loadSettingsPage, replaceHours, updateMoneyDisplay, updateProfile } from "./settings";

const NOW = "2027-01-07T10:00:00+00:00";
const profileRow = {
  id: TENANT.id,
  slug: "bistro",
  name: "Bistro",
  description: null,
  address: null,
  phone: null,
  timezone: "Europe/Bucharest",
  country: "RO",
};
const moneyRow = {
  currency: "RON",
  currency_symbol: "lei",
  symbol_position: "suffix",
  symbol_space: true,
  decimal_separator: ",",
  thousands_separator: ".",
};
const hoursRow = (weekday: number, opens_at: string, closes_at: string, n = 1) => ({
  id: `66666666-6666-4666-8666-66666666666${n}`,
  tenant_id: TENANT.id,
  weekday,
  opens_at,
  closes_at,
  created_at: NOW,
  updated_at: NOW,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.requireManage.mockResolvedValue({
    ok: true,
    data: { tenant: TENANT, user: { id: USER }, role: "owner" },
  });
  m.rpc.mockResolvedValue({ data: null, error: null });
});

const dbError = (code: string, details = "") => ({
  data: null,
  error: { code, details, message: "x" },
});

const profileInput = { name: " Bistro ", description: "", address: null, phone: "" };

describe("every writer starts with requireManage(slug, menu_admin)", () => {
  const writers: [string, () => Promise<unknown>][] = [
    ["updateProfile", () => updateProfile("bistro", profileInput)],
    [
      "updateMoneyDisplay",
      () =>
        updateMoneyDisplay("bistro", {
          symbol: "lei",
          position: "suffix",
          space: true,
          decimal_separator: ",",
          thousands_separator: ".",
        }),
    ],
    ["replaceHours", () => replaceHours("bistro", { rows: [] })],
  ];

  for (const [name, call] of writers) {
    it(`${name}: calls the guard first with the route slug and the base feature`, async () => {
      m.rpc.mockResolvedValue({ data: [], error: null });
      await call();
      expect(m.requireManage).toHaveBeenCalledWith("bistro", "menu_admin");
    });

    for (const error of [
      "signed_out",
      "forbidden",
      "access_off",
      "not_in_plan",
      "reauth_required",
      "unavailable",
    ]) {
      it(`${name}: a guard failure (${error}) is returned as is, with no database call and no cache tag`, async () => {
        m.requireManage.mockResolvedValue({ ok: false, error });
        await expect(call()).resolves.toEqual({ ok: false, error });
        expect(m.rpc).not.toHaveBeenCalled();
        expect(m.updateTag).not.toHaveBeenCalled();
      });
    }
  }

  it("the guard runs before the input is looked at (bad input from a signed-out caller is signed_out)", async () => {
    m.requireManage.mockResolvedValue({ ok: false, error: "signed_out" });
    await expect(updateProfile("bistro", { nope: 1 })).resolves.toEqual({
      ok: false,
      error: "signed_out",
    });
  });
});

describe("updateProfile", () => {
  it("parses, sends the route tenant id (never the client's), and drops the tags of the profile", async () => {
    m.rpc.mockResolvedValue({ data: profileRow, error: null });
    const res = await updateProfile("bistro", { ...profileInput, tenant_id: OTHER });
    expect(res).toEqual({ ok: true, data: profileRow });
    expect(m.rpc).toHaveBeenCalledWith("manage_update_profile", {
      p_tenant_id: TENANT.id,
      p_name: "Bistro",
      p_description: null,
      p_address: null,
      p_phone: null,
    });
    expect(m.updateTag.mock.calls.map((c) => c[0]).sort()).toEqual(
      ["tenant:bistro", `tenant:${TENANT.id}`].sort(),
    );
  });

  it("passes the owner's timezone and country when sent", async () => {
    m.rpc.mockResolvedValue({ data: profileRow, error: null });
    await updateProfile("bistro", { ...profileInput, timezone: "Europe/Paris", country: "FR" });
    expect(m.rpc).toHaveBeenCalledWith(
      "manage_update_profile",
      expect.objectContaining({ p_timezone: "Europe/Paris", p_country: "FR" }),
    );
  });

  it("accepts a composite answered as a one-element array", async () => {
    m.rpc.mockResolvedValue({ data: [profileRow], error: null });
    await expect(updateProfile("bistro", profileInput)).resolves.toMatchObject({ ok: true });
  });

  it.each([
    ["an empty name", { ...profileInput, name: "  " }],
    ["a name with a control character", { ...profileInput, name: "Bi\u0007stro" }],
    ["a phone that is not a number", { ...profileInput, phone: "call me" }],
    ["an unknown timezone", { ...profileInput, timezone: "Mars/Base" }],
    ["an unknown country", { ...profileInput, country: "XX" }],
    ["a missing name", {}],
    ["no input", undefined],
  ])("invalid input (%s): invalid_input, no database call, no tag", async (_n, input) => {
    await expect(updateProfile("bistro", input)).resolves.toMatchObject({
      ok: false,
      error: "invalid_input",
    });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it.each([
    [dbError("42501", "timezone"), { ok: false, error: "owner_only", detail: "timezone" }],
    [dbError("42501", "country"), { ok: false, error: "owner_only", detail: "country" }],
    [dbError("22023", "phone"), { ok: false, error: "invalid_input", detail: "phone" }],
    [
      dbError("MG008", "orders,queue"),
      { ok: false, error: "timezone_blocked", blockers: ["orders", "queue"] },
    ],
    [dbError("MG014", "profile"), { ok: false, error: "demo_locked", detail: "profile" }],
    [dbError("PL001", "menu_admin"), { ok: false, error: "not_in_plan" }],
    [dbError("57014"), { ok: false, error: "unavailable" }],
  ])("a database error maps to a key and drops no tag: %j", async (answer, expected) => {
    m.rpc.mockResolvedValue(answer);
    await expect(updateProfile("bistro", profileInput)).resolves.toEqual(expected);
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("a malformed answer is unavailable, but the write has committed, so the tags are dropped", async () => {
    m.rpc.mockResolvedValue({ data: { id: "x" }, error: null });
    await expect(updateProfile("bistro", profileInput)).resolves.toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(m.updateTag).toHaveBeenCalledTimes(2);
  });
});

describe("updateMoneyDisplay", () => {
  const input = {
    symbol: " € ",
    position: "prefix",
    space: true,
    decimal_separator: ".",
    thousands_separator: ",",
  };

  it("calls set_tenant_money_display for the route tenant and drops the tags of the profile", async () => {
    m.rpc.mockResolvedValue({
      data: {
        ...moneyRow,
        currency_symbol: "€",
        symbol_position: "prefix",
        decimal_separator: ".",
        thousands_separator: ",",
      },
      error: null,
    });
    const res = await updateMoneyDisplay("bistro", { ...input, currency: "USD", tenant_id: OTHER });
    expect(res).toMatchObject({ ok: true, data: { currency: "RON", currency_symbol: "€" } });
    expect(m.rpc).toHaveBeenCalledWith("set_tenant_money_display", {
      p_tenant_id: TENANT.id,
      p_symbol: "€",
      p_position: "prefix",
      p_space: true,
      p_decimal_separator: ".",
      p_thousands_separator: ",",
    });
    expect(m.updateTag.mock.calls.map((c) => c[0]).sort()).toEqual(
      ["tenant:bistro", `tenant:${TENANT.id}`].sort(),
    );
  });

  it.each([
    ["equal separators", { ...input, thousands_separator: "." }],
    ["a symbol of 9 characters", { ...input, symbol: "123456789" }],
    ["an empty symbol", { ...input, symbol: "  " }],
    ["a bad position", { ...input, position: "middle" }],
    ["a thousands separator outside the list", { ...input, thousands_separator: ";" }],
  ])("invalid input (%s) is refused before the database", async (_n, bad) => {
    await expect(updateMoneyDisplay("bistro", bad)).resolves.toMatchObject({
      ok: false,
      error: "invalid_input",
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("maps a database refusal and drops no tag", async () => {
    m.rpc.mockResolvedValue(dbError("22023", "separators"));
    await expect(updateMoneyDisplay("bistro", input)).resolves.toEqual({
      ok: false,
      error: "invalid_input",
      detail: "separators",
    });
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

describe("replaceHours", () => {
  const rows = [
    { weekday: 0, opens_at: "11:00", closes_at: "23:00" },
    { weekday: 1, opens_at: "00:00", closes_at: "12:00" },
    { weekday: 1, opens_at: "12:00", closes_at: "00:00" },
  ];

  it("replaces the week and answers it as an editor model, dropping only the hours tag", async () => {
    m.rpc.mockResolvedValue({
      data: [
        hoursRow(0, "11:00:00", "23:00:00", 1),
        hoursRow(1, "00:00:00", "12:00:00", 2),
        hoursRow(1, "12:00:00", "00:00:00", 3),
      ],
      error: null,
    });
    const res = await replaceHours("bistro", { rows, tenant_id: OTHER });
    expect(m.rpc).toHaveBeenCalledWith("manage_replace_hours", {
      p_tenant_id: TENANT.id,
      p_rows: rows,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data[0]).toEqual({
        weekday: 0,
        allDay: false,
        periods: [{ opens_at: "11:00", closes_at: "23:00" }],
      });
      expect(res.data[1]).toEqual({ weekday: 1, allDay: true, periods: [] });
      expect(res.data[2]!.periods).toEqual([]);
    }
    expect(m.updateTag.mock.calls.map((c) => c[0])).toEqual([`tenant:${TENANT.id}:hours`]);
  });

  it("an empty week is a valid week of Closed", async () => {
    m.rpc.mockResolvedValue({ data: [], error: null });
    const res = await replaceHours("bistro", { rows: [] });
    expect(res.ok).toBe(true);
    expect(m.updateTag).toHaveBeenCalledWith(`tenant:${TENANT.id}:hours`);
  });

  it.each([
    ["a weekday of 7", [{ weekday: 7, opens_at: "11:00", closes_at: "23:00" }]],
    ["a time off the 15-minute grid", [{ weekday: 0, opens_at: "11:10", closes_at: "23:00" }]],
    ["opening equal to closing", [{ weekday: 0, opens_at: "11:00", closes_at: "11:00" }]],
    ["24:00", [{ weekday: 0, opens_at: "11:00", closes_at: "24:00" }]],
    ["more than 70 rows", Array.from({ length: 71 }, () => rows[0])],
  ])("invalid rows (%s) are refused before the database", async (_n, bad) => {
    await expect(replaceHours("bistro", { rows: bad })).resolves.toMatchObject({
      ok: false,
      error: "invalid_input",
    });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("an overlap is hours_overlap with the weekday, and no tag is dropped", async () => {
    m.rpc.mockResolvedValue(dbError("MG001", "4"));
    await expect(replaceHours("bistro", { rows })).resolves.toEqual({
      ok: false,
      error: "hours_overlap",
      detail: "4",
    });
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

describe("loadSettingsPage", () => {
  beforeEach(() => {
    m.requireManagePage.mockResolvedValue({
      tenant: TENANT,
      role: "manager",
    });
    m.profile = { data: { ...profileRow, is_demo: false }, error: null };
    m.tables.tenants = { data: moneyRow, error: null };
    m.tables.opening_hours = {
      data: [hoursRow(0, "11:00:00", "23:00:00", 1)],
      error: null,
    };
  });

  it("guards the page for menu_admin with next=/manage/settings and returns the form data", async () => {
    const res = await loadSettingsPage("bistro");
    expect(m.requireManagePage).toHaveBeenCalledWith("bistro", "menu_admin", {
      next: "/manage/settings",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.viewerRole).toBe("manager");
    expect(res.data.isDemo).toBe(false);
    expect(res.data.profile).toMatchObject({
      name: "Bistro",
      timezone: "Europe/Bucharest",
      country: "RO",
    });
    expect(res.data.money).toEqual(moneyRow);
    expect(res.data.hours.rows).toHaveLength(1);
    expect(res.data.hours.week).toHaveLength(7);
    expect(res.data.hours.week[0]!.periods).toEqual([{ opens_at: "11:00", closes_at: "23:00" }]);
    expect(res.data.timezones).toContain("Europe/Bucharest");
    expect(res.data.timezones).toContain("UTC");
    expect(res.data.countries).toContainEqual({ code: "RO", dialCode: "40" });
  });

  it("carries the demo flag", async () => {
    m.profile = { data: { ...profileRow, is_demo: true }, error: null };
    m.requireManagePage.mockResolvedValue({ tenant: { ...TENANT, is_demo: true }, role: "owner" });
    const res = await loadSettingsPage("bistro");
    expect(res.ok && res.data.isDemo).toBe(true);
  });

  it("reads the profile through manage_get_profile with the route tenant id", async () => {
    m.profileCalls.length = 0;
    await loadSettingsPage("bistro");
    expect(m.profileCalls).toEqual([{ p_tenant_id: TENANT.id }]);
  });

  it("a failed or malformed profile read fails the load", async () => {
    m.profile = { data: null, error: { message: "x" } };
    await expect(loadSettingsPage("bistro")).resolves.toEqual({ ok: false, error: "unavailable" });
    m.profile = { data: { id: "x" }, error: null };
    await expect(loadSettingsPage("bistro")).resolves.toEqual({ ok: false, error: "unavailable" });
  });

  it.each([
    ["tenants", { data: null, error: { message: "x" } }],
    ["tenants", { data: null, error: null }],
    ["tenants", { data: { currency: "x" }, error: null }],
    ["opening_hours", { data: null, error: { message: "x" } }],
    ["opening_hours", { data: [{ weekday: 9 }], error: null }],
  ])("a failed or malformed read (%s) fails the whole load", async (table, answer) => {
    m.tables[table] = answer;
    await expect(loadSettingsPage("bistro")).resolves.toEqual({ ok: false, error: "unavailable" });
  });
});

describe("a refused input names its field (so the form can highlight it)", () => {
  const input = {
    symbol: "lei",
    position: "suffix",
    space: true,
    decimal_separator: ",",
    thousands_separator: ".",
  };
  it.each([
    ["profile name", () => updateProfile("bistro", { ...profileInput, name: " " }), "name"],
    ["profile phone", () => updateProfile("bistro", { ...profileInput, phone: "call" }), "phone"],
    [
      "profile timezone",
      () => updateProfile("bistro", { ...profileInput, timezone: "Mars/Base" }),
      "timezone",
    ],
    [
      "money symbol",
      () => updateMoneyDisplay("bistro", { ...input, symbol: "123456789" }),
      "symbol",
    ],
    [
      "money position",
      () => updateMoneyDisplay("bistro", { ...input, position: "middle" }),
      "position",
    ],
    [
      "hours rows (the top-level field)",
      () =>
        replaceHours("bistro", { rows: [{ weekday: 7, opens_at: "11:00", closes_at: "23:00" }] }),
      "rows",
    ],
  ])("%s", async (_n, call, detail) => {
    await expect(call()).resolves.toEqual({ ok: false, error: "invalid_input", detail });
  });

  it("gives no detail for a field outside the allow-list, or for a non-object input", async () => {
    await expect(updateProfile("bistro", undefined)).resolves.toEqual({
      ok: false,
      error: "invalid_input",
    });
    await expect(updateMoneyDisplay("bistro", "x")).resolves.toEqual({
      ok: false,
      error: "invalid_input",
    });
  });
});
