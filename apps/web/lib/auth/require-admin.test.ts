import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getUser: vi.fn(),
  getClaims: vi.fn(),
  rpc: vi.fn(),
  hasToken: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
  forbidden: vi.fn(() => {
    throw new Error("FORBIDDEN");
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: m.redirect, forbidden: m.forbidden }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: m.getUser, getClaims: m.getClaims }, rpc: m.rpc }),
}));
vi.mock("./reauth-token", () => ({ hasValidReauthToken: m.hasToken }));

import { requireAdmin, requireAdminResult } from "./require-admin";

const user = { id: "55555555-5555-4555-8555-555555555555", email: "admin@platform.test" };

beforeEach(() => {
  vi.clearAllMocks();
  m.getUser.mockResolvedValue({ data: { user }, error: null });
  m.getClaims.mockResolvedValue({ data: { claims: { session_id: "sess-1" } }, error: null });
  m.rpc.mockResolvedValue({ data: true, error: null });
  m.hasToken.mockResolvedValue(true);
});

describe("requireAdmin", () => {
  it("returns the admin when session, role and token are all fine", async () => {
    await expect(requireAdmin()).resolves.toEqual({ userId: user.id, email: user.email });
    expect(m.rpc).toHaveBeenCalledWith("is_platform_admin");
    expect(m.hasToken).toHaveBeenCalledWith("admin", user.id, "sess-1");
  });

  it("signed out -> login with next", async () => {
    m.getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(requireAdmin({ next: "/admin/tenants/x" })).rejects.toThrow(
      `REDIRECT:/admin/login?next=${encodeURIComponent("/admin/tenants/x")}`,
    );
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("not an admin -> 403, and the token is not even looked at", async () => {
    m.rpc.mockResolvedValue({ data: false, error: null });
    await expect(requireAdmin()).rejects.toThrow("FORBIDDEN");
    expect(m.hasToken).not.toHaveBeenCalled();
  });

  it("admin without a valid token -> reauth, an unsafe next is dropped", async () => {
    m.hasToken.mockResolvedValue(false);
    await expect(requireAdmin({ next: "//evil.com" })).rejects.toThrow("REDIRECT:/admin/reauth");
  });

  it("a session without an id has no valid token (spec 007 AC 14): reauth, and the token is not checked", async () => {
    m.getClaims.mockResolvedValue({ data: { claims: {} }, error: null });
    expect(await requireAdminResult()).toEqual({ ok: false, error: "reauth_required" });
    expect(m.hasToken).not.toHaveBeenCalled();
  });

  it("never opens when Auth or the RPC fails", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(requireAdmin()).rejects.toThrow("Could not verify");
    m.getUser.mockResolvedValue({ data: { user: null }, error: { status: 503 } });
    await expect(requireAdmin()).rejects.toThrow("Could not verify");
  });
});

describe("requireAdminResult", () => {
  it("returns values instead of redirects", async () => {
    expect(await requireAdminResult()).toEqual({
      ok: true,
      data: { userId: user.id, email: user.email },
    });
    m.hasToken.mockResolvedValue(false);
    expect(await requireAdminResult()).toEqual({ ok: false, error: "reauth_required" });
    m.rpc.mockResolvedValue({ data: false, error: null });
    expect(await requireAdminResult()).toEqual({ ok: false, error: "forbidden" });
    m.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await requireAdminResult()).toEqual({ ok: false, error: "signed_out" });
  });
});
