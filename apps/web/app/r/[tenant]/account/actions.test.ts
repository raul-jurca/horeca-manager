import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  requireMember: vi.fn(),
  loadMyTenants: vi.fn(),
  rpc: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: m.requireMember }));
vi.mock("@/lib/account/memberships", async (orig) => ({
  ...(await orig<typeof import("@/lib/account/memberships")>()),
  loadMyTenants: m.loadMyTenants,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: m.rpc,
    from: () => ({ upsert: m.upsert }),
    auth: { updateUser: m.updateUser, signOut: m.signOut },
  }),
}));

import { changeMyPassword, updateDisplayName, updateTheme } from "./actions";

const tenant = (is_demo: boolean) => ({ id: "t1", slug: "bar", name: "Bar", is_demo });
const member = (is_demo = false) => ({
  tenant: tenant(is_demo),
  user: { id: "u1", email: "a@b.test" },
  role: "waiter",
  displayName: "Ana",
});
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const pw = {
  tenant: "bar",
  current_password: "old-password-1",
  new_password: "new-password-12",
  confirm_password: "new-password-12",
};

beforeEach(() => {
  vi.clearAllMocks();
  m.requireMember.mockResolvedValue(member());
  m.loadMyTenants.mockResolvedValue([{ slug: "bar", name: "Bar", is_demo: false, role: "waiter" }]);
  m.rpc.mockResolvedValue({ data: true, error: null });
  m.updateUser.mockResolvedValue({ error: null });
  m.signOut.mockResolvedValue({ error: null });
  m.upsert.mockResolvedValue({ error: null });
});

describe("updateDisplayName", () => {
  it("saves through update_my_display_name with the tenant id of the route", async () => {
    m.rpc.mockResolvedValue({ data: "Ana B", error: null });
    const res = await updateDisplayName(null, form({ tenant: "bar", name: "  Ana B  " }));
    expect(res).toEqual({ ok: true, data: { name: "Ana B" } });
    expect(m.requireMember).toHaveBeenCalledWith("bar", undefined, { next: "/account" });
    expect(m.rpc).toHaveBeenCalledWith("update_my_display_name", {
      p_tenant_id: "t1",
      p_name: "Ana B",
    });
  });

  it("the demo guard runs first: no database call on the demo restaurant", async () => {
    m.requireMember.mockResolvedValue(member(true));
    expect(await updateDisplayName(null, form({ tenant: "bar", name: "Ana" }))).toEqual({
      ok: false,
      error: "demo_account_locked",
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["AC001", "demo_account_locked"],
    ["22023", "invalid_input"],
    ["42501", "forbidden"],
    ["XX000", "unavailable"],
  ])("maps database error %s to %s", async (code, error) => {
    m.rpc.mockResolvedValue({ data: null, error: { code } });
    expect(await updateDisplayName(null, form({ tenant: "bar", name: "Ana" }))).toEqual({
      ok: false,
      error,
    });
  });

  it.each([
    ["empty", { tenant: "bar", name: "   " }],
    ["too long", { tenant: "bar", name: "x".repeat(41) }],
    ["bidi override", { tenant: "bar", name: "Ana\u202eevil" }],
    ["no tenant", { name: "Ana" }],
  ])("rejects %s before any lookup", async (_n, input) => {
    expect(await updateDisplayName(null, form(input))).toEqual({
      ok: false,
      error: "invalid_input",
    });
    expect(m.requireMember).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("changeMyPassword", () => {
  it("verifies, updates and signs out the others", async () => {
    expect(await changeMyPassword(null, form(pw))).toEqual({ ok: true, data: undefined });
    expect(m.rpc).toHaveBeenCalledWith("verify_my_password", { p: "old-password-1" });
    expect(m.updateUser).toHaveBeenCalledWith({
      password: "new-password-12",
      current_password: "old-password-1",
      data: { password_set: true },
    });
    expect(m.signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("demo restaurant: locked before the password is checked and before Auth is called", async () => {
    m.requireMember.mockResolvedValue(member(true));
    expect(await changeMyPassword(null, form(pw))).toEqual({
      ok: false,
      error: "demo_account_locked",
    });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.updateUser).not.toHaveBeenCalled();
    expect(m.loadMyTenants).not.toHaveBeenCalled();
  });

  it("an account that belongs only to demo restaurants is locked on any page", async () => {
    m.loadMyTenants.mockResolvedValue([
      { slug: "bistro", name: "B", is_demo: true, role: "waiter" },
    ]);
    expect(await changeMyPassword(null, form(pw))).toEqual({
      ok: false,
      error: "demo_account_locked",
    });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.updateUser).not.toHaveBeenCalled();
  });

  it("an account with a real restaurant too is not locked on that restaurant's page", async () => {
    m.loadMyTenants.mockResolvedValue([
      { slug: "bistro", name: "B", is_demo: true, role: "waiter" },
      { slug: "bar", name: "Bar", is_demo: false, role: "waiter" },
    ]);
    expect((await changeMyPassword(null, form(pw))).ok).toBe(true);
  });

  it("never treats unreadable memberships as 'not a demo account'", async () => {
    m.loadMyTenants.mockResolvedValue(null);
    expect(await changeMyPassword(null, form(pw))).toEqual({ ok: false, error: "unavailable" });
    expect(m.updateUser).not.toHaveBeenCalled();
  });

  it("needs a valid slug", async () => {
    expect(await changeMyPassword(null, form({ ...pw, tenant: "WWW" }))).toEqual({
      ok: false,
      error: "invalid_input",
    });
    expect(m.requireMember).not.toHaveBeenCalled();
  });

  it("wrong current password: generic message code, Auth untouched", async () => {
    m.rpc.mockResolvedValue({ data: false, error: null });
    expect(await changeMyPassword(null, form(pw))).toEqual({ ok: false, error: "wrong_password" });
    expect(m.updateUser).not.toHaveBeenCalled();
  });
});

describe("updateTheme", () => {
  it("saves the caller's own theme; the user id comes from the session, not the form", async () => {
    const res = await updateTheme(
      null,
      form({ tenant: "bar", theme: "dark", user_id: "someone-else" }),
    );
    expect(res).toEqual({ ok: true, data: { theme: "dark", persisted: true } });
    expect(m.upsert).toHaveBeenCalledWith(
      { user_id: "u1", theme: "dark" },
      { onConflict: "user_id" },
    );
  });
  it("demo restaurant: ok, but nothing is written (the row is shared by every visitor)", async () => {
    m.requireMember.mockResolvedValue(member(true));
    expect(await updateTheme(null, form({ tenant: "bar", theme: "light" }))).toEqual({
      ok: true,
      data: { theme: "light", persisted: false },
    });
    expect(m.upsert).not.toHaveBeenCalled();
  });
  it("a demo-only account on any page writes nothing", async () => {
    m.loadMyTenants.mockResolvedValue([
      { slug: "bistro", name: "B", is_demo: true, role: "waiter" },
    ]);
    const res = await updateTheme(null, form({ tenant: "bar", theme: "dark" }));
    expect(res).toEqual({ ok: true, data: { theme: "dark", persisted: false } });
    expect(m.upsert).not.toHaveBeenCalled();
  });
  it("rejects an unknown theme", async () => {
    expect(await updateTheme(null, form({ tenant: "bar", theme: "neon" }))).toEqual({
      ok: false,
      error: "invalid_input",
    });
  });
});
