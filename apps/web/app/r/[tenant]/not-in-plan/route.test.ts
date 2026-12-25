import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/routing/tenant-path.server", () => ({
  tenantHref: async (slug: string, path: string) => `/r/${slug}${path === "/" ? "" : path}`,
}));

const m = vi.hoisted(() => ({
  tenant: { id: "t1", slug: "bistro", is_demo: true } as {
    id: string;
    slug: string;
    is_demo: boolean;
  },
  membership: { features: ["public_page"], planCode: "menu" } as unknown,
  membershipFails: false,
  rpc: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next/cache", () => ({
  revalidateTag: m.revalidateTag,
  updateTag: () => {
    throw new Error("updateTag is not allowed in a route handler");
  },
}));
vi.mock("@/lib/tenant/get-tenant", () => ({ getTenantBySlug: async () => m.tenant }));
vi.mock("@/lib/tenant/get-membership", () => ({
  getMembership: async () => {
    if (m.membershipFails) throw new Error("db down");
    return m.membership;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: m.rpc }),
}));

import { GET, POST } from "./route";

const HOST = "localhost:3000";
function post(
  fields: Record<string, string>,
  { origin = `http://${HOST}`, slug = "bistro" }: { origin?: string | null; slug?: string } = {},
) {
  const headers: Record<string, string> = { host: HOST };
  if (origin !== null) headers.origin = origin;
  return POST(
    new Request(`http://${HOST}/r/${slug}/not-in-plan`, {
      method: "POST",
      headers,
      body: new URLSearchParams(fields),
    }),
    { params: Promise.resolve({ tenant: slug }) } as never,
  );
}
const valid = { plan_code: "full", feature: "pos", return_to: "/pos/tables" };

beforeEach(() => {
  vi.clearAllMocks();
  m.tenant = { id: "t1", slug: "bistro", is_demo: true };
  m.membership = { features: ["public_page"], planCode: "menu" };
  m.membershipFails = false;
  m.rpc.mockResolvedValue({ data: null, error: null });
});

describe("POST /r/<tenant>/not-in-plan (switch the demo plan)", () => {
  it("switches the plan and answers 303 to the validated return path", async () => {
    const res = await post(valid);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/r/bistro/pos/tables");
    expect(m.rpc).toHaveBeenNthCalledWith(1, "set_demo_plan", {
      p_tenant_id: "t1",
      p_plan_code: "full",
    });
    expect(m.rpc).toHaveBeenNthCalledWith(2, "notify_demo_plan", { p_tenant_id: "t1" });
    expect(m.revalidateTag).toHaveBeenCalledWith("tenant:bistro", { expire: 0 });
    expect(m.revalidateTag).toHaveBeenCalledWith("tenants", { expire: 0 });
  });

  it("refuses a missing, foreign or null Origin (CSRF) before doing anything", async () => {
    for (const origin of [null, "http://evil.test", "null"]) {
      const res = await post(valid, { origin });
      expect(res.status, String(origin)).toBe(403);
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("refuses a non-member (403)", async () => {
    m.membership = null;
    expect((await post(valid)).status).toBe(403);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("refuses a tenant that is not the demo (403)", async () => {
    m.tenant.is_demo = false;
    expect((await post(valid)).status).toBe(403);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("answers 503 when the membership lookup fails", async () => {
    m.membershipFails = true;
    expect((await post(valid)).status).toBe(503);
  });

  it("rejects bad input with 400 and no database call", async () => {
    for (const bad of [
      { ...valid, plan_code: "enterprise" },
      { ...valid, feature: "teleport" },
      { feature: "pos" },
      { ...valid, return_to: "x".repeat(600) },
    ]) {
      expect((await post(bad)).status).toBe(400);
    }
    expect((await post(valid, { slug: "Bad Slug" })).status).toBe(404);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("never takes the tenant from the form", async () => {
    await post({ ...valid, tenant_id: "99999999-9999-4999-8999-999999999999" });
    expect(JSON.stringify(m.rpc.mock.calls)).not.toContain("9999");
  });

  it.each([
    "//evil.test/x",
    "https://evil.test/",
    "/\\evil.test",
    "/%2F/evil.test",
    "pos",
    "/a/../b",
    "/not-in-plan",
    "/x\r\nSet-Cookie: a=b",
  ])("sends an unsafe return path (%j) to the public page instead", async (return_to) => {
    const res = await post({ ...valid, return_to });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/r/bistro");
  });

  it("goes to the public page when there is no return path", async () => {
    const res = await post({ plan_code: "service", feature: "pos" });
    expect(res.headers.get("location")).toBe("/r/bistro");
  });

  it("re-renders the page with the wait message on the rate limit (429), no redirect", async () => {
    m.rpc.mockResolvedValueOnce({ data: null, error: { message: "demo_plan_rate_limited" } });
    const res = await post(valid);
    expect(res.status).toBe(429);
    expect(res.headers.get("location")).toBeNull();
    const html = await res.text();
    expect(html).toContain("Wait a moment before switching again");
    expect(html).toContain('name="return_to" value="/pos/tables"');
    expect(m.revalidateTag).not.toHaveBeenCalled();
    expect(m.rpc).toHaveBeenCalledTimes(1);
  });

  it("re-renders with a generic error (500) when the switch throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.rpc.mockRejectedValueOnce(new Error("network secret"));
    const res = await post(valid);
    expect(res.status).toBe(500);
    const html = await res.text();
    expect(html).toContain("Could not switch the plan");
    expect(html).not.toContain("secret");
  });

  it("does not leak unexpected database text", async () => {
    m.rpc.mockResolvedValueOnce({ data: null, error: { message: "relation secret" } });
    const res = await post(valid);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret");
  });
});

describe("GET /r/<tenant>/not-in-plan?feature=", () => {
  const get = (query: string) =>
    GET(new Request(`http://${HOST}/r/bistro/not-in-plan${query}`), {
      params: Promise.resolve({ tenant: "bistro" }),
    } as never);
  it("still answers 403 for a valid feature and 404 otherwise", async () => {
    expect((await get("?feature=pos")).status).toBe(403);
    expect((await get("?feature=teleport")).status).toBe(404);
    expect((await get("")).status).toBe(404);
  });
});
