import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "bistro",
  name: "Bistro",
  is_demo: false,
};
const USER = { id: "55555555-5555-4555-8555-555555555555", email: "m@bistro.test" };

const m = vi.hoisted(() => ({
  calls: [] as string[],
  getUser: vi.fn(),
  getClaims: vi.fn(),
  rpc: vi.fn(),
  getTenantBySlug: vi.fn(),
  hasToken: vi.fn(),
  off: vi.fn(),
  touch: vi.fn(),
  requireFeature: vi.fn(),
  tenantHref: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => {
        m.calls.push("session");
        return m.getUser();
      },
      getClaims: async () => m.getClaims(),
    },
    rpc: (name: string, args: unknown) =>
      name === "my_membership_off"
        ? Promise.resolve(m.off(name, args))
        : name === "manage_touch_session"
          ? Promise.resolve(m.touch(name, args))
          : {
              maybeSingle: async () => {
                m.calls.push("member_context");
                return m.rpc(name, args);
              },
            },
  }),
}));
vi.mock("@/lib/tenant/get-tenant", () => ({ getTenantBySlug: m.getTenantBySlug }));
vi.mock("./reauth-token", () => ({
  hasValidManageToken: async (...a: unknown[]) => {
    m.calls.push("token");
    return m.hasToken(...a);
  },
  verifyAndSlideManageToken: async (...a: unknown[]) => {
    m.calls.push("token");
    return m.hasToken(...a);
  },
}));
vi.mock("@/lib/plans/require-feature", async (orig) => ({
  ...(await orig<typeof import("@/lib/plans/require-feature")>()),
  requireFeature: m.requireFeature,
}));
vi.mock("@/lib/routing/tenant-path.server", () => ({ tenantHref: m.tenantHref }));

import {
  checkManageAccess,
  describeError,
  requireManage,
  requireManagePage,
} from "./require-manage";

const ctx = (over: Record<string, unknown> = {}) => ({
  data: {
    role: "manager",
    display_name: "Ana",
    plan_code: "service",
    features: ["menu_admin", "pos", "tables_admin", "stats_basic"],
    ...over,
  },
  error: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.calls.length = 0;
  m.getTenantBySlug.mockResolvedValue(TENANT);
  m.getUser.mockResolvedValue({ data: { user: USER }, error: null });
  m.getClaims.mockResolvedValue({ data: { claims: { session_id: "sess-1" } }, error: null });
  m.rpc.mockResolvedValue(ctx());
  m.hasToken.mockResolvedValue(true);
  m.off.mockReturnValue({ data: false, error: null });
  m.touch.mockReturnValue({ data: true, error: null });
  m.tenantHref.mockImplementation(async (slug: string, path: string) => `/r/${slug}${path}`);
});

describe("requireManage (actions and handlers)", () => {
  it("returns the context in the order session, membership, token", async () => {
    const res = await requireManage("bistro");
    expect(res).toEqual({
      ok: true,
      data: {
        tenant: TENANT,
        user: USER,
        role: "manager",
        displayName: "Ana",
        planCode: "service",
        features: ["menu_admin", "pos", "tables_admin", "stats_basic"],
      },
    });
    expect(m.calls).toEqual(["session", "member_context", "token"]);
    expect(m.rpc).toHaveBeenCalledWith("member_context", { p_tenant_id: TENANT.id });
  });

  it("checks the token against the user and the ROUTE tenant's id", async () => {
    await requireManage("bistro");
    expect(m.getTenantBySlug).toHaveBeenCalledWith("bistro");
    expect(m.hasToken).toHaveBeenCalledWith(USER.id, TENANT.id, "sess-1");
  });

  it("a session without an id -> signed_out (the token is bound to the session)", async () => {
    m.getClaims.mockResolvedValue({ data: null, error: null });
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "signed_out" });
    expect(m.hasToken).not.toHaveBeenCalled();
  });

  it("signed out -> signed_out, nothing after it runs", async () => {
    m.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "signed_out" });
    expect(m.calls).toEqual(["session"]);
  });

  it("Auth down -> unavailable, never open", async () => {
    m.getUser.mockResolvedValue({ data: { user: null }, error: { status: 503 } });
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "unavailable" });
  });

  it("not a member, or turned off (no row) -> forbidden, before the token", async () => {
    m.rpc.mockResolvedValue({ data: null, error: null });
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "forbidden" });
    expect(m.calls).toEqual(["session", "member_context"]);
  });

  it("a turned-off member gets access_off, a stranger forbidden", async () => {
    m.rpc.mockResolvedValue({ data: null, error: null });
    m.off.mockReturnValue({ data: true, error: null });
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "access_off" });
    expect(m.off).toHaveBeenCalledWith("my_membership_off", { p_tenant_id: TENANT.id });
    expect(m.hasToken).not.toHaveBeenCalled();
    m.off.mockReturnValue({ data: false, error: null });
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "forbidden" });
  });

  it.each(["waiter", "host"])("%s -> forbidden, token not looked at", async (role) => {
    m.rpc.mockResolvedValue(ctx({ role }));
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "forbidden" });
    expect(m.hasToken).not.toHaveBeenCalled();
  });

  it("owner and manager pass", async () => {
    for (const role of ["owner", "manager"]) {
      m.rpc.mockResolvedValue(ctx({ role }));
      expect((await requireManage("bistro")).ok).toBe(true);
    }
  });

  it("a demoted member fails even though the token is still valid", async () => {
    m.hasToken.mockResolvedValue(true);
    m.rpc.mockResolvedValue(ctx({ role: "waiter" }));
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "forbidden" });
  });

  it("missing page feature -> not_in_plan, before the token", async () => {
    m.rpc.mockResolvedValue(ctx({ features: ["menu_admin"] }));
    expect(await requireManage("bistro", "tables_admin")).toEqual({
      ok: false,
      error: "not_in_plan",
    });
    expect(m.hasToken).not.toHaveBeenCalled();
  });

  it("defaults to menu_admin and accepts a list where any one is enough", async () => {
    m.rpc.mockResolvedValue(ctx({ features: ["pos"] }));
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "not_in_plan" });
    m.rpc.mockResolvedValue(ctx({ features: ["stats_basic"] }));
    expect((await requireManage("bistro", ["stats_basic", "stats_full"])).ok).toBe(true);
  });

  it("no token -> reauth_required", async () => {
    m.hasToken.mockResolvedValue(false);
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "reauth_required" });
  });

  it("a token check that throws (secret unusable) -> unavailable", async () => {
    m.hasToken.mockRejectedValue(new Error("REAUTH_TOKEN_SECRET must be set"));
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "unavailable" });
  });

  it("database or malformed context -> unavailable", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "unavailable" });
    m.rpc.mockResolvedValue({ data: { role: "emperor" }, error: null });
    expect(await requireManage("bistro")).toEqual({ ok: false, error: "unavailable" });
  });

  it("an unknown tenant is the 404 thrown by the lookup", async () => {
    m.getTenantBySlug.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(requireManage("nope")).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("checkManageAccess (the re-auth action, no token yet)", () => {
  it("runs session, membership and plan but never the token, and hands back the client", async () => {
    const res = await checkManageAccess("bistro");
    expect(res.ok && res.supabase).toBeTruthy();
    expect(m.calls).toEqual(["session", "member_context"]);
    expect(m.hasToken).not.toHaveBeenCalled();
  });
});

describe("requireManagePage", () => {
  const gate = { tenant: TENANT, user: USER, role: "manager", features: ["menu_admin"] };
  beforeEach(() => {
    m.requireFeature.mockResolvedValue(gate);
  });

  it("requires owner or manager and the feature first (requireFeature), then the token", async () => {
    await expect(
      requireManagePage("bistro", "tables_admin", { next: "/manage/tables" }),
    ).resolves.toBe(gate);
    expect(m.requireFeature).toHaveBeenCalledWith("bistro", "tables_admin", ["owner", "manager"], {
      next: "/manage/tables",
    });
    expect(m.hasToken).toHaveBeenCalledWith(USER.id, TENANT.id, "sess-1");
  });

  it("a 403 from requireFeature stops before the token", async () => {
    m.requireFeature.mockImplementation(async () => {
      throw new Error("FORBIDDEN");
    });
    await expect(requireManagePage("bistro")).rejects.toThrow("FORBIDDEN");
    expect(m.hasToken).not.toHaveBeenCalled();
  });

  it("no token -> redirect to the unlock page with next (none for /manage itself)", async () => {
    m.hasToken.mockResolvedValue(false);
    await expect(requireManagePage("bistro", "menu_admin", { next: "/manage/qr" })).rejects.toThrow(
      `REDIRECT:/r/bistro/manage/unlock?next=${encodeURIComponent("/manage/qr")}`,
    );
    await expect(requireManagePage("bistro")).rejects.toThrow("REDIRECT:/r/bistro/manage/unlock");
    expect(m.redirect).toHaveBeenLastCalledWith("/r/bistro/manage/unlock");
  });

  it("a session without an id -> redirect to unlock, the token is never checked", async () => {
    m.getClaims.mockResolvedValue({ data: null, error: null });
    await expect(requireManagePage("bistro")).rejects.toThrow("REDIRECT:/r/bistro/manage/unlock");
    expect(m.hasToken).not.toHaveBeenCalled();
  });

  it("slides the database session after a valid token (both idle clocks move on a page load)", async () => {
    await requireManagePage("bistro");
    expect(m.touch).toHaveBeenCalledWith("manage_touch_session", { p_tenant_id: TENANT.id });
  });

  it("a valid cookie but no live database session -> redirect to unlock (never open)", async () => {
    m.touch.mockReturnValue({ data: false, error: null });
    await expect(requireManagePage("bistro", "menu_admin", { next: "/manage/qr" })).rejects.toThrow(
      `REDIRECT:/r/bistro/manage/unlock?next=${encodeURIComponent("/manage/qr")}`,
    );
  });

  it("no cookie token: the database is not touched", async () => {
    m.hasToken.mockResolvedValue(false);
    await expect(requireManagePage("bistro")).rejects.toThrow("REDIRECT");
    expect(m.touch).not.toHaveBeenCalled();
  });

  it("a failed touch call is an error (stage session-touch), not a lock", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    m.touch.mockReturnValue({ data: null, error: { code: "08006", message: "down" } });
    await expect(requireManagePage("bistro")).rejects.toThrow("Could not verify");
    expect(spy.mock.calls[0]![1]).toMatchObject({ stage: "session-touch" });
    spy.mockRestore();
  });

  it("checks the token with the session id", async () => {
    await requireManagePage("bistro");
    expect(m.hasToken).toHaveBeenCalledWith(expect.anything(), expect.anything(), "sess-1");
  });

  it("drops an unsafe next", async () => {
    m.hasToken.mockResolvedValue(false);
    await expect(requireManagePage("bistro", "menu_admin", { next: "//evil.com" })).rejects.toThrow(
      "REDIRECT:/r/bistro/manage/unlock",
    );
    expect(m.redirect).toHaveBeenLastCalledWith("/r/bistro/manage/unlock");
  });

  it("an unusable secret is an error, never open", async () => {
    m.hasToken.mockRejectedValue(new Error("secret"));
    await expect(requireManagePage("bistro")).rejects.toThrow("Could not verify");
  });

  it("logs the cause (stage, name, message, code, status) and keeps it as the error's cause, never the objects it held", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const cause = Object.assign(new TypeError("fetch failed"), {
      code: "ECONNRESET",
      status: 503,
      cookie: "hm_manage=SECRET",
    });
    m.hasToken.mockRejectedValue(cause);
    const err = await requireManagePage("bistro").catch((e: unknown) => e);
    expect((err as Error).cause).toBe(cause);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![1]).toEqual({
      stage: "token",
      name: "TypeError",
      message: "fetch failed",
      code: "ECONNRESET",
      status: 503,
    });
    expect(JSON.stringify(spy.mock.calls)).not.toContain("SECRET");
    spy.mockRestore();
  });

  it("describeError of a non-object says only its type", () => {
    expect(describeError("boom")).toEqual({ value: "string" });
    expect(describeError(null)).toEqual({ value: "object" });
  });
});
