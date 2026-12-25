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

describe("proxy: private booking link headers (spec 004 AC 7)", () => {
  const token = "0123456789abcdef0123456789abcdef";
  it.each([
    ["path form", "localhost:3000", `/r/bistro/book/${token}`],
    ["subdomain form", "bistro.localhost:3000", `/book/${token}`],
    ["calendar file", "bistro.localhost:3000", `/book/${token}/calendar.ics`],
  ])("sends no-referrer and noindex on the %s", async (_n, host, path) => {
    const res = await proxy(req(host, path));
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("does not add them to the booking page or the menu", async () => {
    for (const [host, path] of [
      ["localhost:3000", "/r/bistro/book"],
      ["bistro.localhost:3000", "/menu"],
    ] as const) {
      const res = await proxy(req(host, path));
      expect(res.headers.get("referrer-policy")).toBeNull();
      expect(res.headers.get("x-robots-tag")).toBeNull();
    }
  });

  it("keeps them when the gate answers (not in plan does not strip the link headers)", async () => {
    m.gateTenantRequest.mockResolvedValue(NextResponse.next());
    const res = await proxy(req("bistro.localhost:3000", `/book/${token}`));
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });
});
