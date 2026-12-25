import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ calls: [] as string[], rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  updateTag: (t: string) => m.calls.push(`updateTag:${t}`),
  revalidateTag: (t: string, p: unknown) => m.calls.push(`revalidateTag:${t}:${JSON.stringify(p)}`),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (fn: string, args: unknown) => {
      m.calls.push(`rpc:${fn}`);
      return m.rpc(fn, args);
    },
  }),
}));

import { applyDemoPlan } from "./apply-demo-plan";

const tenant = { id: "t1", slug: "bistro" };
beforeEach(() => {
  m.calls.length = 0;
  m.rpc.mockResolvedValue({ data: null, error: null });
});

describe("applyDemoPlan", () => {
  it("in a route handler: set, expire every tag with revalidateTag, then notify", async () => {
    await applyDemoPlan({ tenant, planCode: "full", invalidation: "route-handler" });
    expect(m.calls).toEqual([
      "rpc:set_demo_plan",
      'revalidateTag:tenant:bistro:{"expire":0}',
      'revalidateTag:tenant:t1:menu:{"expire":0}',
      'revalidateTag:tenant:t1:hours:{"expire":0}',
      'revalidateTag:tenants:{"expire":0}',
      "rpc:notify_demo_plan",
    ]);
  });
  it("in a Server Action: updateTag, never revalidateTag", async () => {
    await applyDemoPlan({ tenant, planCode: "menu", invalidation: "server-action" });
    expect(m.calls.filter((c) => c.startsWith("updateTag"))).toHaveLength(4);
    expect(m.calls.some((c) => c.startsWith("revalidateTag"))).toBe(false);
  });
  it("stops before invalidating or notifying when set_demo_plan fails", async () => {
    m.rpc.mockResolvedValueOnce({ data: null, error: { message: "demo_plan_rate_limited" } });
    const res = await applyDemoPlan({ tenant, planCode: "full", invalidation: "route-handler" });
    expect(res.ok).toBe(false);
    expect(m.calls).toEqual(["rpc:set_demo_plan"]);
  });
});
