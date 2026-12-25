import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { REAUTH_COOKIES } from "@/lib/auth/reauth-token-core";
import { POST } from "./route";

const call = (headers: Record<string, string>) =>
  POST(
    new NextRequest("http://localhost:3113/api/manage/revoke", {
      method: "POST",
      headers: { host: "localhost:3113", cookie: `${REAUTH_COOKIES.manage.name}=abc`, ...headers },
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
  });
});
