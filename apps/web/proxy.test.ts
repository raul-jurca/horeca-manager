import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  gateAdminRequest: vi.fn(),
  gateTenantRequest: vi.fn(),
  refreshSession: vi.fn(),
}));

vi.mock("@/lib/routing/gate-admin", () => ({ gateAdminRequest: m.gateAdminRequest }));
vi.mock("@/lib/routing/gate-tenant", () => ({ gateTenantRequest: m.gateTenantRequest }));
vi.mock("@/lib/supabase/proxy", () => ({ refreshSession: m.refreshSession }));

import { proxy } from "./proxy";

const req = (host: string, path: string) =>
  new NextRequest(`http://${host}${path}`, { headers: { host } });

beforeEach(() => {
  vi.clearAllMocks();
  m.refreshSession.mockResolvedValue({
    supabase: null,
    requestHeaders: new Headers(),
    apply: (res: NextResponse) => res,
  });
  m.gateAdminRequest.mockResolvedValue(null);
  m.gateTenantRequest.mockResolvedValue(null);
});

describe("proxy: /auth/* (spec 010 N4)", () => {
  it.each([
    ["root host", "localhost:3000"],
    ["tenant subdomain", "bistro.localhost:3000"],
    ["unknown subdomain", "nobody.localhost:3000"],
  ])("passes /auth/confirm and /auth/reset through untouched on the %s", async (_n, host) => {
    for (const path of ["/auth/confirm?token_hash=abc&type=recovery", "/auth/reset"]) {
      const res = await proxy(req(host, path));
      expect(res.headers.get("x-middleware-rewrite")).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
      expect(res.status).toBe(200);
    }
    expect(m.gateAdminRequest).not.toHaveBeenCalled();
    expect(m.gateTenantRequest).not.toHaveBeenCalled();
  });

  it.each([
    ["root host", "localhost:3000"],
    ["tenant subdomain", "bistro.localhost:3000"],
    ["unknown subdomain", "nobody.localhost:3000"],
  ])("passes /invite/<id> through untouched on the %s", async (_n, host) => {
    const res = await proxy(req(host, "/invite/0b9f2c1e-4d3a-4f5b-8c7d-1e2f3a4b5c6d"));
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(m.gateAdminRequest).not.toHaveBeenCalled();
    expect(m.gateTenantRequest).not.toHaveBeenCalled();
  });

  it("does not pass other /invite paths through on a tenant subdomain", async () => {
    const res = await proxy(req("bistro.localhost:3000", "/invite/other"));
    expect(new URL(res.headers.get("x-middleware-rewrite")!).pathname).toBe(
      "/r/bistro/invite/other",
    );
  });

  it("still rewrites other paths on a tenant subdomain and runs the gates", async () => {
    const res = await proxy(req("bistro.localhost:3000", "/forgot-password"));
    expect(new URL(res.headers.get("x-middleware-rewrite")!).pathname).toBe(
      "/r/bistro/forgot-password",
    );
    expect(m.gateTenantRequest).toHaveBeenCalledOnce();
  });
});
