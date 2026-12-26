import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getClaims, captured } = vi.hoisted(() => ({
  getClaims: vi.fn(),
  captured: {
    setAll: undefined as undefined | ((c: unknown[], h: Record<string, string>) => void),
  },
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _u: string,
    _k: string,
    opts: { cookies: { setAll: typeof captured.setAll } },
  ) => {
    captured.setAll = opts.cookies.setAll;
    return { auth: { getClaims } };
  },
}));

import { routeRequest } from "@/lib/routing/route-request";
import { refreshSession, skipsSessionRefresh } from "./proxy";

const mk = (path: string, cookie?: string) =>
  new NextRequest(`http://localhost:3111${path}`, cookie ? { headers: { cookie } } : undefined);

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
});

const refresh = (cookieValue: string) =>
  getClaims.mockImplementation(async () => {
    captured.setAll!(
      [
        {
          name: "sb-abc-auth-token",
          value: cookieValue,
          options: { domain: "example.com", path: "/" },
        },
      ],
      { "Cache-Control": "private, no-store" },
    );
    return { data: null, error: null };
  });

describe("refreshSession", () => {
  it("never forwards a client-sent proxy mark (issue #238), with or without an auth cookie", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    for (const cookie of [undefined, "sb-abc-auth-token=1"]) {
      const request = new NextRequest("http://localhost:3111/r/bistro/tenant-closed", {
        headers: { "x-hm-proxy-rewrite": "1", ...(cookie ? { cookie } : {}) },
      });
      const session = await refreshSession(request);
      expect(session.requestHeaders.has("x-hm-proxy-rewrite"), String(cookie)).toBe(false);
      const routed = session.apply(routeRequest(request, session.requestHeaders));
      expect(routed.headers.get("x-middleware-request-x-hm-proxy-rewrite")).toBeNull();
    }
  });

  it("skips /api and requests without an auth cookie", async () => {
    await refreshSession(mk("/api/x", "sb-abc-auth-token=1"));
    await refreshSession(mk("/r/bistro"));
    await refreshSession(mk("/r/bistro", "other=1"));
    expect(getClaims).not.toHaveBeenCalled();
    expect(skipsSessionRefresh("/apiary")).toBe(false);
  });

  it("refreshes when an auth cookie exists (also chunked)", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    await refreshSession(mk("/r/bistro/pos", "sb-abc-auth-token.0=1"));
    expect(getClaims).toHaveBeenCalledOnce();
  });

  it("forwards refreshed cookies to the rest of the request on a next response", async () => {
    refresh("new");
    const request = mk("/r/bistro", "sb-abc-auth-token=old; other=1");
    const session = await refreshSession(request);
    const res = session.apply(routeRequest(request, session.requestHeaders));
    // (b) the downstream render sees the new cookie, not the old one
    expect(res.headers.get("x-middleware-request-cookie")).toContain("sb-abc-auth-token=new");
    expect(res.headers.get("x-middleware-request-cookie")).not.toContain("old");
    expect(res.headers.get("x-middleware-request-cookie")).toContain("other=1");
    // (a) the browser gets Set-Cookie, host-only, plus cache headers
    expect(res.cookies.get("sb-abc-auth-token")?.value).toBe("new");
    expect(res.headers.get("set-cookie")).not.toMatch(/domain/i);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("forwards refreshed cookies on a rewrite response and a not-found rewrite", async () => {
    const cases: [string, string, string][] = [
      ["bistro.localhost:3111", "/", "/r/bistro"],
      ["localhost:3111", "/r/www", "/"],
    ];
    for (const [host, path, target] of cases) {
      vi.clearAllMocks();
      refresh("new");
      const request = new NextRequest(`http://${host}${path}`, {
        headers: { host, cookie: "sb-abc-auth-token=old" },
      });
      const session = await refreshSession(request);
      const res = session.apply(routeRequest(request, session.requestHeaders));
      expect(res.headers.get("x-middleware-rewrite")).toContain(target);
      expect(res.headers.get("x-middleware-request-cookie")).toBe("sb-abc-auth-token=new");
      expect(res.cookies.get("sb-abc-auth-token")?.value).toBe("new");
    }
  });

  it("sets secure cookies in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    refresh("new");
    const session = await refreshSession(mk("/", "sb-abc-auth-token=old"));
    const res = session.apply(NextResponse.next());
    expect(res.headers.get("set-cookie")).toMatch(/secure/i);
  });

  it("leaves the response untouched when the token is fresh", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    const request = mk("/", "sb-abc-auth-token=old");
    const session = await refreshSession(request);
    const res = session.apply(routeRequest(request, session.requestHeaders));
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(res.headers.get("x-middleware-request-cookie")).toBe("sb-abc-auth-token=old");
  });

  it("does not break the request when the refresh throws", async () => {
    getClaims.mockRejectedValue(new Error("network"));
    const session = await refreshSession(mk("/", "sb-abc-auth-token=1"));
    expect(session.apply(NextResponse.next()).headers.get("set-cookie")).toBeNull();
  });

  it("does nothing when Supabase env is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    await refreshSession(mk("/", "sb-abc-auth-token=1"));
    expect(getClaims).not.toHaveBeenCalled();
  });
});
