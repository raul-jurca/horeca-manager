import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "bistro",
  name: "Bistro",
  is_demo: false,
};
const USER = { id: "55555555-5555-4555-8555-555555555555", email: "m@bistro.test" };

const m = vi.hoisted(() => ({
  checkManageAccess: vi.fn(),
  rpc: vi.fn(),
  issue: vi.fn(),
  clear: vi.fn(),
  getTenantBySlug: vi.fn(),
  closeRpc: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

const rl = vi.hoisted(() => ({ take: vi.fn() }));
vi.mock("@/lib/rate-limit/take", () => ({
  takeRateLimits: rl.take,
  requestIp: async () => "198.51.100.7",
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/auth/reauth-token", () => ({
  issueManageToken: m.issue,
  clearReauthToken: m.clear,
}));
vi.mock("@/lib/auth/require-manage", () => ({ checkManageAccess: m.checkManageAccess }));
vi.mock("@/lib/routing/tenant-path.server", () => ({
  tenantHref: async (slug: string, path: string) => `/r/${slug}${path}`,
}));
vi.mock("@/lib/tenant/get-tenant", () => ({ getTenantBySlug: m.getTenantBySlug }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: m.closeRpc }) }));

import { manageClose, manageUnlock } from "./actions";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const good = { tenant: "bistro", password: "hunter2" };

beforeEach(() => {
  vi.clearAllMocks();
  rl.take.mockResolvedValue({ ok: true });
  m.checkManageAccess.mockResolvedValue({
    ok: true,
    supabase: { rpc: m.rpc },
    sessionId: "sess-1",
    data: { tenant: TENANT, user: USER, role: "manager" },
  });
  m.rpc.mockResolvedValue({ data: true, error: null });
  m.getTenantBySlug.mockResolvedValue(TENANT);
  m.closeRpc.mockResolvedValue({ data: null, error: null });
});

describe("manageUnlock", () => {
  it("verifies the password, issues the token for the user and the route tenant, redirects to /manage", async () => {
    await expect(manageUnlock(null, form(good))).rejects.toThrow("REDIRECT:/r/bistro/manage");
    expect(m.checkManageAccess).toHaveBeenCalledWith("bistro");
    expect(m.rpc).toHaveBeenCalledWith("manage_open_session", {
      p_tenant_id: TENANT.id,
      p_password: "hunter2",
    });
    expect(m.issue).toHaveBeenCalledWith(USER.id, TENANT.id, "sess-1");
  });

  it("goes to a safe next and ignores an unsafe one", async () => {
    await expect(manageUnlock(null, form({ ...good, next: "/manage/qr" }))).rejects.toThrow(
      "REDIRECT:/r/bistro/manage/qr",
    );
    for (const next of ["//evil.com", "https://evil.com", "/pos", "/manage/unlock"]) {
      m.redirect.mockClear();
      await expect(manageUnlock(null, form({ ...good, next }))).rejects.toThrow(
        "REDIRECT:/r/bistro/manage",
      );
      expect(m.redirect).toHaveBeenLastCalledWith("/r/bistro/manage");
    }
  });

  it("wrong password -> wrong_password, no token", async () => {
    m.rpc.mockResolvedValue({ data: false, error: null });
    expect(await manageUnlock(null, form(good))).toEqual({ ok: false, error: "wrong_password" });
    expect(m.issue).not.toHaveBeenCalled();
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("PW001 -> too_many_attempts, no token", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "PW001" } });
    expect(await manageUnlock(null, form(good))).toEqual({ ok: false, error: "too_many_attempts" });
    expect(m.issue).not.toHaveBeenCalled();
  });

  it("42501 -> forbidden; 42501 with detail session -> signed_out; PL001 -> not_in_plan; others -> unavailable", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", details: "role" } });
    expect(await manageUnlock(null, form(good))).toEqual({ ok: false, error: "forbidden" });
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect(await manageUnlock(null, form(good))).toEqual({ ok: false, error: "forbidden" });
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", details: "session" } });
    expect(await manageUnlock(null, form(good))).toEqual({ ok: false, error: "signed_out" });
    m.rpc.mockResolvedValue({ data: null, error: { code: "PL001", details: "menu_admin" } });
    expect(await manageUnlock(null, form(good))).toEqual({ ok: false, error: "not_in_plan" });
    expect(m.issue).not.toHaveBeenCalled();
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    expect(await manageUnlock(null, form(good))).toEqual({ ok: false, error: "unavailable" });
  });

  it.each(["signed_out", "forbidden", "not_in_plan", "unavailable"] as const)(
    "a failed access check (%s) is returned and the password is never checked",
    async (error) => {
      m.checkManageAccess.mockResolvedValue({ ok: false, error });
      expect(await manageUnlock(null, form(good))).toEqual({ ok: false, error });
      expect(m.rpc).not.toHaveBeenCalled();
      expect(m.issue).not.toHaveBeenCalled();
    },
  );

  it("a non-manager (waiter) cannot unlock: the access check says forbidden", async () => {
    m.checkManageAccess.mockResolvedValue({ ok: false, error: "forbidden" });
    expect(await manageUnlock(null, form(good))).toEqual({ ok: false, error: "forbidden" });
    expect(m.issue).not.toHaveBeenCalled();
  });

  it.each([
    ["empty password", { tenant: "bistro", password: "" }],
    ["missing password", { tenant: "bistro" }],
    ["bad slug", { tenant: "Bad_Slug", password: "x" }],
    ["missing tenant", { password: "x" }],
    ["password too long", { tenant: "bistro", password: "x".repeat(201) }],
  ])("rejects %s without any lookup", async (_n, input) => {
    expect(await manageUnlock(null, form(input))).toEqual({ ok: false, error: "invalid_input" });
    expect(m.checkManageAccess).not.toHaveBeenCalled();
  });

  it("takes neither the email nor a tenant id from the form", async () => {
    await expect(
      manageUnlock(null, form({ ...good, email: "boss@other.test", tenant_id: "x" })),
    ).rejects.toThrow("REDIRECT");
    expect(m.rpc).toHaveBeenCalledWith("manage_open_session", {
      p_tenant_id: TENANT.id,
      p_password: "hunter2",
    });
    expect(m.issue).toHaveBeenCalledWith(USER.id, TENANT.id, "sess-1");
  });

  it("never issues a token when the secret is unusable", async () => {
    m.issue.mockRejectedValue(new Error("REAUTH_TOKEN_SECRET must be set"));
    expect(await manageUnlock(null, form(good))).toEqual({ ok: false, error: "unavailable" });
    expect(m.redirect).not.toHaveBeenCalled();
  });
});

describe("manageClose", () => {
  it("ends the database session, clears the manage token and lands on the unlock page", async () => {
    await expect(manageClose(form({ tenant: "bistro" }))).rejects.toThrow(
      "REDIRECT:/r/bistro/manage/unlock",
    );
    expect(m.closeRpc).toHaveBeenCalledWith("manage_close_session", { p_tenant_id: TENANT.id });
    expect(m.clear).toHaveBeenCalledWith("manage");
  });

  it("still clears the cookie and redirects when the database call fails", async () => {
    m.closeRpc.mockRejectedValue(new Error("down"));
    await expect(manageClose(form({ tenant: "bistro" }))).rejects.toThrow("REDIRECT");
    expect(m.clear).toHaveBeenCalledWith("manage");
  });

  it("404s an unknown or missing tenant without clearing", async () => {
    m.getTenantBySlug.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(manageClose(form({}))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(m.getTenantBySlug).toHaveBeenCalledWith("");
    expect(m.clear).not.toHaveBeenCalled();
    expect(m.closeRpc).not.toHaveBeenCalled();
  });
});

describe("manageUnlock rate limits (spec 007 AC 10, 11)", () => {
  const limited = { ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 120 } };

  it("counts the IP before the access check and the user before the password", async () => {
    const order: string[] = [];
    rl.take.mockImplementation(async (c: { bucket: string }) => {
      order.push(c.bucket);
      return { ok: true };
    });
    m.checkManageAccess.mockImplementation(async () => {
      order.push("access");
      return {
        ok: true,
        supabase: { rpc: m.rpc },
        sessionId: "sess-1",
        data: { tenant: TENANT, user: USER, role: "manager" },
      };
    });
    await manageUnlock(null, form(good)).catch(() => undefined);
    expect(order).toEqual(["manage-reauth.ip", "access", "manage-reauth.user"]);
    expect(rl.take).toHaveBeenLastCalledWith({ bucket: "manage-reauth.user", value: USER.id });
  });

  it("over the IP limit: RATE_LIMITED before the access check", async () => {
    rl.take.mockResolvedValue(limited);
    expect(await manageUnlock(null, form(good))).toEqual(limited);
    expect(m.checkManageAccess).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("over the user limit: RATE_LIMITED, and the password never reaches the database", async () => {
    rl.take.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(limited);
    expect(await manageUnlock(null, form(good))).toEqual(limited);
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.issue).not.toHaveBeenCalled();
  });

  it("the limiter being down is `unavailable` and the password is not checked (fail closed)", async () => {
    rl.take.mockResolvedValue({ ok: false, error: "unavailable" });
    expect(await manageUnlock(null, form(good))).toEqual({ ok: false, error: "unavailable" });
    expect(m.rpc).not.toHaveBeenCalled();
  });
});
