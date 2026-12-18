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

import { refreshSession, skipsSessionRefresh } from "./proxy";

const mk = (path: string, cookie?: string) =>
  new NextRequest(`http://localhost:3111${path}`, cookie ? { headers: { cookie } } : undefined);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
});

describe("refreshSession", () => {
  it("skips /api and requests without an auth cookie", async () => {
    await refreshSession(mk("/api/x", "sb-abc-auth-token=1"), NextResponse.next());
    await refreshSession(mk("/r/bistro"), NextResponse.next());
    await refreshSession(mk("/r/bistro", "other=1"), NextResponse.next());
    expect(getClaims).not.toHaveBeenCalled();
    expect(skipsSessionRefresh("/apiary")).toBe(false);
  });

  it("refreshes when an auth cookie exists (also chunked)", async () => {
    getClaims.mockResolvedValue({ data: null, error: null });
    await refreshSession(mk("/r/bistro/pos", "sb-abc-auth-token.0=1"), NextResponse.next());
    expect(getClaims).toHaveBeenCalledOnce();
  });

  it("copies refreshed cookies onto the same rewrite response, host-only", async () => {
    getClaims.mockImplementation(async () => {
      captured.setAll!(
        [
          {
            name: "sb-abc-auth-token",
            value: "new",
            options: { domain: "example.com", path: "/" },
          },
        ],
        { "Cache-Control": "private, no-store" },
      );
      return { data: null, error: null };
    });
    const rewrite = NextResponse.rewrite(new URL("http://localhost:3111/r/bistro"));
    const res = await refreshSession(mk("/", "sb-abc-auth-token=old"), rewrite);
    expect(res).toBe(rewrite);
    expect(res.headers.get("x-middleware-rewrite")).toContain("/r/bistro");
    const cookie = res.cookies.get("sb-abc-auth-token");
    expect(cookie?.value).toBe("new");
    expect(res.headers.get("set-cookie")).not.toMatch(/domain/i);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("does not break the response when the refresh throws", async () => {
    getClaims.mockRejectedValue(new Error("network"));
    const res = NextResponse.next();
    await expect(refreshSession(mk("/", "sb-abc-auth-token=1"), res)).resolves.toBe(res);
  });

  it("does nothing when Supabase env is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    await refreshSession(mk("/", "sb-abc-auth-token=1"), NextResponse.next());
    expect(getClaims).not.toHaveBeenCalled();
  });
});
