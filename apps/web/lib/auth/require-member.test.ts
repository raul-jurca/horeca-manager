import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getTenantBySlug: vi.fn(),
  getMembership: vi.fn(),
  getUser: vi.fn(),
  tenantHref: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
  forbidden: vi.fn(() => {
    throw new Error("FORBIDDEN");
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: m.redirect, forbidden: m.forbidden }));
vi.mock("@/lib/tenant/get-tenant", () => ({ getTenantBySlug: m.getTenantBySlug }));
vi.mock("@/lib/tenant/get-membership", () => ({ getMembership: m.getMembership }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: m.getUser } }),
}));
vi.mock("@/lib/routing/tenant-path.server", () => ({ tenantHref: m.tenantHref }));

import { requireMember } from "./require-member";

const tenant = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "bistro",
  name: "Bistro",
  timezone: "Europe/Bucharest",
};
const user = { id: "55555555-5555-4555-8555-555555555555", email: "w@bistro.demo" };

beforeEach(() => {
  vi.clearAllMocks();
  m.getTenantBySlug.mockResolvedValue(tenant);
  m.tenantHref.mockImplementation(async (slug: string, path: string) => `/r/${slug}${path}`);
  m.getUser.mockResolvedValue({ data: { user: null }, error: null });
});

describe("requireMember", () => {
  it("propagates notFound for an unknown tenant", async () => {
    m.getTenantBySlug.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(requireMember("nope")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(m.getMembership).not.toHaveBeenCalled();
  });

  it("looks membership up by the resolved tenant id, not anything client-sent", async () => {
    m.getMembership.mockResolvedValue({ user, role: "waiter", displayName: "Andrei Popa" });
    await requireMember("bistro");
    expect(m.getMembership).toHaveBeenCalledWith(tenant.id);
  });

  it("redirects a signed-out visitor to login, with an encoded safe next", async () => {
    m.getMembership.mockResolvedValue(null);
    await expect(requireMember("bistro", undefined, { next: "/pos?t=1" })).rejects.toThrow(
      "REDIRECT:/r/bistro/login?next=%2Fpos%3Ft%3D1",
    );
  });

  it("redirects to plain login when next is absent or unsafe", async () => {
    m.getMembership.mockResolvedValue(null);
    await expect(requireMember("bistro")).rejects.toThrow("REDIRECT:/r/bistro/login");
    await expect(requireMember("bistro", undefined, { next: "//evil.com" })).rejects.toThrow(
      /^REDIRECT:\/r\/bistro\/login$/,
    );
  });

  it("returns 403 for a signed-in user who is not a member", async () => {
    m.getMembership.mockResolvedValue(null);
    m.getUser.mockResolvedValue({ data: { user }, error: null });
    await expect(requireMember("bistro")).rejects.toThrow("FORBIDDEN");
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("returns 403 when the role is not allowed", async () => {
    m.getMembership.mockResolvedValue({ user, role: "waiter", displayName: "Andrei Popa" });
    await expect(requireMember("bistro", ["owner", "manager"])).rejects.toThrow("FORBIDDEN");
  });

  it("returns tenant, user and role when the role is allowed", async () => {
    m.getMembership.mockResolvedValue({ user, role: "manager", displayName: "Andrei Popa" });
    await expect(requireMember("bistro", ["owner", "manager"])).resolves.toEqual({
      tenant,
      user,
      role: "manager",
      displayName: "Andrei Popa",
    });
  });

  it("allows any member when no roles are given", async () => {
    m.getMembership.mockResolvedValue({ user, role: "host", displayName: "Andrei Popa" });
    await expect(requireMember("bistro")).resolves.toMatchObject({ role: "host" });
  });
});
