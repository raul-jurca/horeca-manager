import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { REAUTH_COOKIES, signReauthToken } from "@/lib/auth/reauth-token-core";

const m = vi.hoisted(() => ({ rpc: vi.fn(), throws: false }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    if (m.throws) throw new Error("cookies unavailable");
    return { rpc: m.rpc };
  },
}));

import { POST } from "./route";

const TENANT = "11111111-1111-4111-8111-111111111111";
const token = () => signReauthToken({ sub: "u1", scope: "manage", tid: TENANT, sid: "sess-1" });

beforeEach(() => {
  m.rpc.mockReset();
  m.rpc.mockResolvedValue({ data: null, error: null });
  m.throws = false;
});

const call = (headers: Record<string, string>, cookie = "abc") =>
  POST(
    new NextRequest("http://localhost:3113/api/manage/revoke", {
      method: "POST",
      headers: {
        host: "localhost:3113",
        cookie: `${REAUTH_COOKIES.manage.name}=${cookie}`,
        ...headers,
      },
    }),
  );

describe("POST /api/manage/revoke (client exit)", () => {
  it("expires the manage cookie for a same-origin caller", async () => {
    const res = await call({ "sec-fetch-site": "same-origin" });
    expect(res.status).toBe(204);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const cookie = res.cookies.get(REAUTH_COOKIES.manage.name)!;
    expect(cookie.value).toBe("");
    expect(cookie.maxAge).toBe(0);
    expect(cookie.path).toBe("/");
  });

  it("ends this Auth session's database sessions, whatever the cookie holds", async () => {
    const res = await call({ "sec-fetch-site": "same-origin" }, token());
    expect(res.status).toBe(204);
    expect(m.rpc).toHaveBeenCalledWith("manage_close_my_sessions", { p_all: false });
    m.rpc.mockClear();
    await call({ "sec-fetch-site": "same-origin" }, "abc");
    expect(m.rpc).toHaveBeenCalledWith("manage_close_my_sessions", { p_all: false });
  });

  it("a failing database call still gives the 204 and the expired cookie", async () => {
    m.throws = true;
    const res = await call({ "sec-fetch-site": "same-origin" }, token());
    expect(res.status).toBe(204);
    expect(res.cookies.get(REAUTH_COOKIES.manage.name)!.maxAge).toBe(0);
  });

  it("accepts a matching Origin when Fetch Metadata is missing", async () => {
    expect((await call({ origin: "http://localhost:3113" })).status).toBe(204);
  });

  it("clears even without Fetch Metadata or Origin (revocation must not depend on a header)", async () => {
    expect((await call({})).status).toBe(204);
  });

  it("refuses an explicit cross-site caller and leaves the cookie alone", async () => {
    const bad: Record<string, string>[] = [
      { "sec-fetch-site": "cross-site" },
      { origin: "https://evil.test" },
    ];
    for (const h of bad) {
      const res = await call(h);
      expect(res.status).toBe(403);
      expect(res.cookies.get(REAUTH_COOKIES.manage.name)).toBeUndefined();
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });
});
