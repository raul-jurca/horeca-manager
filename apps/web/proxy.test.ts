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

describe("proxy: staff areas and password pages are never framed", () => {
  it.each([
    ["manage, path form", "localhost:3000", "/r/bistro/manage/unlock"],
    ["manage, subdomain form", "bistro.localhost:3000", "/manage"],
    ["encoded manage", "localhost:3000", "/r/bistro/%6Danage"],
    ["pos", "localhost:3000", "/r/bistro/pos"],
    ["account", "bistro.localhost:3000", "/account"],
    ["admin", "localhost:3000", "/admin/tenants"],
    ["login", "localhost:3000", "/r/bistro/login"],
    ["root-host forgot-password", "localhost:3000", "/forgot-password"],
    ["root-host login", "localhost:3000", "/login"],
    ["encoded auth reset", "localhost:3000", "/auth/%72eset"],
    ["encoded first segment", "localhost:3000", "/%61uth/reset"],
    ["auth reset .rsc", "bistro.localhost:3000", "/auth/reset.rsc"],
    ["encoded invite", "localhost:3000", "/invite/%30b9f2c1e-4d3a-4f5b-8c7d-1e2f3a4b5c6d"],
    ["auth reset (platform path)", "bistro.localhost:3000", "/auth/reset"],
    ["invite (platform path)", "localhost:3000", "/invite/0b9f2c1e-4d3a-4f5b-8c7d-1e2f3a4b5c6d"],
  ])("sends frame-ancestors 'none' and DENY: %s", async (_n, host, path) => {
    const res = await proxy(req(host, path));
    expect(res.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
  });

  it("keeps them on an answer of the gate (a redirect or a 403)", async () => {
    m.gateTenantRequest.mockResolvedValue(NextResponse.redirect("http://localhost:3000/x", 307));
    const res = await proxy(req("localhost:3000", "/r/bistro/pos"));
    expect(res.status).toBe(307);
    expect(res.headers.get("x-frame-options")).toBe("DENY");
  });

  it("leaves the public pages alone", async () => {
    for (const path of ["/", "/r/bistro", "/r/bistro/menu"]) {
      const res = await proxy(req("localhost:3000", path));
      expect(res.headers.get("x-frame-options"), path).toBeNull();
    }
  });
});

describe("proxy: /manage documents are not stored", () => {
  it.each([
    ["path form", "localhost:3000", "/r/bistro/manage/qr"],
    ["subdomain form", "bistro.localhost:3000", "/manage"],
    ["unlock page", "localhost:3000", "/r/bistro/manage/unlock"],
    ["encoded spelling", "localhost:3000", "/r/bistro/%6Danage"],
  ])("sends Cache-Control: no-store: %s", async (_n, host, path) => {
    const res = await proxy(req(host, path));
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("leaves the cache headers of other pages alone", async () => {
    const res = await proxy(req("localhost:3000", "/r/bistro/menu"));
    expect(res.headers.get("cache-control")).toBeNull();
  });
});
