import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  requireMember: vi.fn(),
  rpc: vi.fn(),
  updateTag: vi.fn(),
  calls: [] as string[],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidateTag: () => {
    throw new Error("a Server Action must use updateTag");
  },
  updateTag: (tag: string) => {
    m.calls.push(`updateTag:${tag}`);
    m.updateTag(tag);
  },
}));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: m.requireMember }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (fn: string, args: unknown) => {
      m.calls.push(`rpc:${fn}`);
      return m.rpc(fn, args);
    },
  }),
}));

import { setDemoPlan } from "./plan-actions";

const TENANT = "11111111-1111-4111-8111-111111111111";
const OTHER = "99999999-9999-4999-8999-999999999999";

beforeEach(() => {
  vi.clearAllMocks();
  m.calls.length = 0;
  m.requireMember.mockResolvedValue({
    tenant: { id: TENANT, slug: "bistro", name: "Bistro", timezone: "Europe/Bucharest" },
    user: { id: "u", email: null },
    role: "host",
  });
  m.rpc.mockResolvedValue({ data: null, error: null });
});

describe("setDemoPlan", () => {
  it("runs set_demo_plan, then updateTag for the tenant's public tags, then notify_demo_plan", async () => {
    const res = await setDemoPlan("bistro", "service");
    expect(res).toEqual({ ok: true, data: { plan_code: "service" } });
    expect(m.calls).toEqual([
      "rpc:set_demo_plan",
      "updateTag:tenant:bistro",
      `updateTag:tenant:${TENANT}:menu`,
      `updateTag:tenant:${TENANT}:hours`,
      "updateTag:tenants",
      "rpc:notify_demo_plan",
    ]);
    expect(m.rpc).toHaveBeenNthCalledWith(1, "set_demo_plan", {
      p_tenant_id: TENANT,
      p_plan_code: "service",
    });
    expect(m.rpc).toHaveBeenNthCalledWith(2, "notify_demo_plan", { p_tenant_id: TENANT });
  });

  it("allows any role (a host switches the plan too)", async () => {
    await expect(setDemoPlan("bistro", "menu")).resolves.toMatchObject({ ok: true });
    expect(m.requireMember).toHaveBeenCalledWith("bistro"); // no role list
  });

  it("rejects an unknown plan or bad slug before the session or the database", async () => {
    for (const [slug, plan] of [
      ["bistro", "enterprise"],
      ["bistro", ""],
      ["Bad Slug", "full"],
    ] as const) {
      await expect(setDemoPlan(slug, plan)).resolves.toMatchObject({
        ok: false,
        error: { code: "invalid_input" },
      });
    }
    expect(m.requireMember).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("uses the route tenant, never a client-sent id", async () => {
    await setDemoPlan("bistro", "full");
    expect(JSON.stringify(m.rpc.mock.calls)).not.toContain(OTHER);
  });

  it("maps PL003 to the wait message and does not invalidate or notify", async () => {
    m.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "demo_plan_rate_limited", details: "" },
    });
    await expect(setDemoPlan("bistro", "full")).resolves.toEqual({
      ok: false,
      error: {
        code: "demo_plan_rate_limited",
        message: "Wait a moment before switching again",
      },
    });
    expect(m.calls).toEqual(["rpc:set_demo_plan"]);
  });

  it("maps PL004 and forbidden, without touching caches", async () => {
    m.rpc.mockResolvedValueOnce({ data: null, error: { message: "not_demo_tenant" } });
    await expect(setDemoPlan("bistro", "full")).resolves.toMatchObject({
      ok: false,
      error: { code: "not_demo_tenant" },
    });
    m.rpc.mockResolvedValueOnce({ data: null, error: { message: "forbidden" } });
    await expect(setDemoPlan("bistro", "full")).resolves.toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("does not leak unexpected database text", async () => {
    m.rpc.mockResolvedValueOnce({ data: null, error: { message: "relation secret" } });
    const res = await setDemoPlan("bistro", "full");
    expect(res).toMatchObject({ ok: false, error: { code: "internal" } });
    expect(JSON.stringify(res)).not.toContain("secret");
  });

  it("still succeeds when only the broadcast fails (the plan did change)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.rpc
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    await expect(setDemoPlan("bistro", "full")).resolves.toMatchObject({ ok: true });
  });

  it("lets auth failures through", async () => {
    m.requireMember.mockRejectedValue(new Error("REDIRECT"));
    await expect(setDemoPlan("bistro", "full")).rejects.toThrow("REDIRECT");
    expect(m.rpc).not.toHaveBeenCalled();
  });
});
