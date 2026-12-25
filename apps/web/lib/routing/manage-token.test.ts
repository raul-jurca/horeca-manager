import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { shouldRevokeManage, isUserNavigation, revokeManageCookie } from "./manage-token";

const ROOT = "localhost:3193";
const COOKIE = { cookie: "hm_manage=abc" };

function req(
  path: string,
  headers: Record<string, string> = {},
  opts: { method?: string; host?: string } = {},
) {
  return new NextRequest(`http://localhost:3193${path}`, {
    method: opts.method ?? "GET",
    headers: { host: opts.host ?? ROOT, ...headers },
  });
}

describe("shouldRevokeManage: revoke on a real navigation away from /manage, never on a prefetch", () => {
  const away = ["/r/bistro/pos", "/r/bistro/pos/kitchen", "/r/bistro/account"];

  it.each(away)("revokes on a real navigation to %s", (path) => {
    expect(shouldRevokeManage(req(path, COOKIE), ROOT)).toBe(true);
    expect(shouldRevokeManage(req(path, { ...COOKIE, rsc: "1" }), ROOT)).toBe(true);
  });

  it("revokes on the subdomain form too", () => {
    const host = "bistro.localhost:3193";
    expect(shouldRevokeManage(req("/pos", COOKIE, { host }), ROOT)).toBe(true);
    expect(shouldRevokeManage(req("/account", COOKIE, { host }), ROOT)).toBe(true);
    expect(shouldRevokeManage(req("/manage/qr", COOKIE, { host }), ROOT)).toBe(false);
  });

  it.each([
    ["Next-Router-Prefetch", "1"],
    ["Next-Router-Segment-Prefetch", "/_tree"],
    ["Purpose", "prefetch"],
    ["Sec-Purpose", "prefetch"],
    ["Sec-Purpose", "prefetch;prerender"],
  ])("does NOT revoke on a prefetch (%s: %s)", (name, value) => {
    for (const path of away) {
      expect(shouldRevokeManage(req(path, { ...COOKIE, [name]: value }), ROOT), path).toBe(false);
    }
  });

  it("does not revoke without a cookie", () => {
    expect(shouldRevokeManage(req("/r/bistro/pos"), ROOT)).toBe(false);
  });

  it("does not revoke for /manage itself, in any spelling", () => {
    for (const path of [
      "/r/bistro/manage",
      "/r/bistro/manage/qr",
      "/r/bistro/manage/unlock",
      "/r/bistro/%6Danage/qr",
      "/r/bistro/manage/..%2Fpos",
      "/r/bistro/pos/..%2Fmanage",
    ]) {
      expect(shouldRevokeManage(req(path, COOKIE), ROOT), path).toBe(false);
    }
  });

  it("does not revoke for public pages, platform pages, /api or another host's paths", () => {
    for (const path of ["/r/bistro", "/r/bistro/menu", "/r/bistro/book", "/", "/api/x", "/admin"]) {
      expect(shouldRevokeManage(req(path, COOKIE), ROOT), path).toBe(false);
    }
  });

  it("does not revoke on a Server Action POST (not a navigation)", () => {
    expect(
      shouldRevokeManage(
        req("/r/bistro/pos", { ...COOKIE, "next-action": "x" }, { method: "POST" }),
        ROOT,
      ),
    ).toBe(false);
  });
});

describe("isUserNavigation", () => {
  it("is GET/HEAD and not a prefetch", () => {
    expect(isUserNavigation(req("/r/bistro/manage"))).toBe(true);
    expect(isUserNavigation(req("/r/bistro/manage", {}, { method: "HEAD" }))).toBe(true);
    expect(isUserNavigation(req("/r/bistro/manage", { "next-router-prefetch": "1" }))).toBe(false);
    expect(isUserNavigation(req("/r/bistro/manage", {}, { method: "POST" }))).toBe(false);
  });
});

describe("revokeManageCookie", () => {
  it("expires hm_manage on the path it was set on", () => {
    expect(revokeManageCookie()).toMatchObject({
      name: "hm_manage",
      value: "",
      options: { maxAge: 0, path: "/", httpOnly: true },
    });
  });
});
