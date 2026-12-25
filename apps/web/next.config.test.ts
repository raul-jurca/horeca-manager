import { describe, expect, it } from "vitest";
import nextConfig, { STAFF_NO_FRAMING_HEADERS } from "./next.config";

describe("staff areas are never framed (L5)", () => {
  it("sends frame-ancestors 'none' and X-Frame-Options DENY", () => {
    expect(STAFF_NO_FRAMING_HEADERS).toEqual([
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
      { key: "X-Frame-Options", value: "DENY" },
    ]);
  });

  it("covers /manage, /pos, /account and /admin in path and subdomain form, and not public pages", async () => {
    const rules = (await nextConfig.headers!()).filter((r) =>
      r.headers.some((h) => h.key === "X-Frame-Options"),
    );
    // The two route features these sources use: `:tenant` (one segment) and a trailing `/:path*` (zero or more).
    const toRegExp = (source: string) =>
      new RegExp(`^${source.replace("/:path*", "(?:/.*)?").replace(":tenant", "[^/]+")}$`);
    const framed = (path: string) => rules.some((r) => toRegExp(r.source).test(path));
    for (const p of [
      "/r/bistro/manage",
      "/r/bistro/manage/unlock",
      "/r/bistro/manage/qr",
      "/r/bistro/pos",
      "/r/bistro/pos/queue",
      "/r/bistro/account",
      "/manage",
      "/manage/unlock",
      "/pos/tables",
      "/account",
      "/admin",
      "/admin/tenants",
    ]) {
      expect(framed(p), p).toBe(true);
    }
    for (const p of [
      "/",
      "/r/bistro",
      "/r/bistro/menu",
      "/r/bistro/queue/abc",
      "/menu",
      "/managers",
    ]) {
      expect(framed(p), p).toBe(false);
    }
  });
});
