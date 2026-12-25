import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ verifyOtp: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { verifyOtp: m.verifyOtp } }),
}));

import { GET } from "./route";

const ID = "0b1f6c1e-3d3a-4c55-9a53-0d9e2f4f7a10";
const call = (qs: string, host = "localhost:3000") =>
  GET(new NextRequest(`http://${host}/auth/confirm?${qs}`, { headers: { host } }));
const where = (res: Response) => res.headers.get("location");

beforeEach(() => {
  vi.clearAllMocks();
  m.verifyOtp.mockResolvedValue({ error: null });
});

describe("GET /auth/confirm", () => {
  it("verifies the token hash and redirects to the allowed next, on the host used", async () => {
    const res = await call(
      "token_hash=abc&type=recovery&next=/auth/reset",
      "bistro.localhost:3000",
    );
    expect(m.verifyOtp).toHaveBeenCalledWith({ token_hash: "abc", type: "recovery" });
    expect(res.status).toBe(303);
    expect(where(res)).toBe("http://bistro.localhost:3000/auth/reset");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("reduces an absolute same-origin next (an invite's RedirectTo) to its path", async () => {
    const next = encodeURIComponent(`http://localhost:3000/invite/${ID}`);
    const res = await call(`token_hash=abc&type=invite&next=${next}`);
    expect(where(res)).toBe(`http://localhost:3000/invite/${ID}`);
  });

  it.each([
    ["another origin", "https://evil.example/auth/reset"],
    ["protocol-relative", "//evil.example/auth/reset"],
    ["a page that is not on the list", "/pos"],
    ["admin", "/admin"],
    ["encoded slash", "%2F%2Fevil.example"],
    ["double encoded", "%252Fevil.example"],
    ["backslash", "/\\evil.example"],
    ["userinfo trick", "http://localhost:3000@evil.example/auth/reset"],
    ["javascript:", "javascript:alert(1)"],
  ])("falls back to / for %s (and the user is still signed in by the link)", async (_n, next) => {
    const res = await call(`token_hash=abc&type=recovery&next=${encodeURIComponent(next)}`);
    expect(where(res)).toBe("http://localhost:3000/");
  });

  it("a missing next goes to /", async () => {
    expect(where(await call("token_hash=abc&type=recovery"))).toBe("http://localhost:3000/");
  });

  it("a bad or used link goes to the expired page and creates nothing", async () => {
    m.verifyOtp.mockResolvedValue({ error: { status: 403, code: "otp_expired" } });
    const res = await call("token_hash=abc&type=recovery&next=/auth/reset");
    expect(where(res)).toBe("http://localhost:3000/auth/reset?error=expired");
  });

  it.each([
    ["a missing token", "type=recovery&next=/auth/reset"],
    ["an unknown type", "token_hash=abc&type=signup&next=/auth/reset"],
    ["email_change", "token_hash=abc&type=email_change"],
    ["an oversized token", `token_hash=${"a".repeat(300)}&type=recovery`],
  ])("%s never reaches verifyOtp", async (_n, qs) => {
    const res = await call(qs);
    expect(m.verifyOtp).not.toHaveBeenCalled();
    expect(where(res)).toBe("http://localhost:3000/auth/reset?error=expired");
  });
});
