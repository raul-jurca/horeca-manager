import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  requireAdminResult: vi.fn(),
  loadMyTenants: vi.fn(),
  rpc: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/require-admin", () => ({ requireAdminResult: m.requireAdminResult }));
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

import { changeAdminPassword, updateAdminTheme } from "./actions";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const pw = {
  current_password: "old-password-1",
  new_password: "new-password-12",
  confirm_password: "new-password-12",
};

beforeEach(() => {
  vi.clearAllMocks();
  m.requireAdminResult.mockResolvedValue({ ok: true, data: { userId: "a1", email: "a@p.test" } });
  m.loadMyTenants.mockResolvedValue([]);
  m.rpc.mockResolvedValue({ data: true, error: null });
  m.updateUser.mockResolvedValue({ error: null });
  m.signOut.mockResolvedValue({ error: null });
  m.upsert.mockResolvedValue({ error: null });
});

describe("admin account actions", () => {
  it("changes the password of a platform admin", async () => {
    expect(await changeAdminPassword(null, form(pw))).toEqual({ ok: true, data: undefined });
    expect(m.signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it.each([
    ["signed_out", "signed_out"],
    ["forbidden", "forbidden"],
    ["reauth_required", "reauth_required"],
    ["invalid_credentials", "forbidden"],
  ])("a failed admin gate (%s) stops before any password check", async (gateError, error) => {
    m.requireAdminResult.mockResolvedValue({ ok: false, error: gateError });
    expect(await changeAdminPassword(null, form(pw))).toEqual({ ok: false, error });
    expect(await updateAdminTheme(null, form({ theme: "dark" }))).toEqual({ ok: false, error });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.updateUser).not.toHaveBeenCalled();
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("an admin account that belongs only to demo restaurants is locked", async () => {
    m.loadMyTenants.mockResolvedValue([
      { slug: "bistro", name: "B", is_demo: true, role: "owner" },
    ]);
    expect(await changeAdminPassword(null, form(pw))).toEqual({
      ok: false,
      error: "demo_account_locked",
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("unreadable memberships are an error, not 'unlocked'", async () => {
    m.loadMyTenants.mockResolvedValue(null);
    expect(await changeAdminPassword(null, form(pw))).toEqual({ ok: false, error: "unavailable" });
  });

  it("an admin that belongs only to demo restaurants saves no theme", async () => {
    m.loadMyTenants.mockResolvedValue([
      { slug: "bistro", name: "B", is_demo: true, role: "owner" },
    ]);
    const res = await updateAdminTheme(null, form({ theme: "dark" }));
    expect(res).toEqual({ ok: true, data: { theme: "dark", persisted: false } });
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("saves the theme for the admin's own user id", async () => {
    await updateAdminTheme(null, form({ theme: "dark" }));
    expect(m.upsert).toHaveBeenCalledWith(
      { user_id: "a1", theme: "dark" },
      { onConflict: "user_id" },
    );
  });
});
