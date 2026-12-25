import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { shouldRevokeManage, isUserNavigation, revokeManageCookie } from "./manage-token";

const ROOT = "localhost:3193";
const COOKIE = { cookie: "hm_manage=abc" };
/** What a browser sends for a page load. */
const DOC = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };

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

describe("shouldRevokeManage: only a top-level document navigation away from /manage revokes (U16)", () => {
  const away = ["/r/bistro/pos", "/r/bistro/pos/kitchen", "/r/bistro/account"];

  it.each(away)("revokes on a page load of %s (navigate + document)", (path) => {
    expect(shouldRevokeManage(req(path, { ...COOKIE, ...DOC }), ROOT)).toBe(true);
    // A navigation that carries the RSC header still counts: the browser's own metadata decides.
    expect(shouldRevokeManage(req(path, { ...COOKIE, ...DOC, rsc: "1" }), ROOT)).toBe(true);
  });

  it("revokes on the subdomain form too", () => {
    const host = "bistro.localhost:3193";
    expect(shouldRevokeManage(req("/pos", { ...COOKIE, ...DOC }, { host }), ROOT)).toBe(true);
    expect(shouldRevokeManage(req("/account", { ...COOKIE, ...DOC }, { host }), ROOT)).toBe(true);
    expect(shouldRevokeManage(req("/manage/qr", { ...COOKIE, ...DOC }, { host }), ROOT)).toBe(
      false,
    );
  });

  it.each([
    [
      "a client-side navigation (fetch, cors, empty dest, RSC)",
      { "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", rsc: "1" },
    ],
    ["an RSC fetch with no Fetch Metadata at all", { rsc: "1" }],
    ["a plain request with no Fetch Metadata (an old browser)", {}],
    [
      "a production prefetch (Next's headers stripped: looks like a client fetch)",
      { "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", rsc: "1", "next-url": "/manage" },
    ],
    [
      "mode navigate but not a document (iframe)",
      { "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" },
    ],
    [
      "a document that is not a navigation (cors)",
      { "sec-fetch-mode": "cors", "sec-fetch-dest": "document" },
    ],
    ["no-cors fetch", { "sec-fetch-mode": "no-cors", "sec-fetch-dest": "empty" }],
  ])("does NOT revoke on %s", (_label, headers) => {
    for (const path of away) {
      expect(shouldRevokeManage(req(path, { ...COOKIE, ...headers }), ROOT), path).toBe(false);
    }
  });

  it.each([
    ["Next-Router-Prefetch", "1"],
    ["Next-Router-Segment-Prefetch", "/_tree"],
    ["Purpose", "prefetch"],
    ["Sec-Purpose", "prefetch"],
    ["Sec-Purpose", "prefetch;prerender"],
  ])(
    "does NOT revoke when a prefetch header is present, even on navigate + document (%s: %s)",
    (name, value) => {
      for (const path of away) {
        expect(
          shouldRevokeManage(req(path, { ...COOKIE, ...DOC, [name]: value }), ROOT),
          path,
        ).toBe(false);
      }
    },
  );

  it("does not revoke without a cookie", () => {
    expect(shouldRevokeManage(req("/r/bistro/pos", DOC), ROOT)).toBe(false);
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
      expect(shouldRevokeManage(req(path, { ...COOKIE, ...DOC }), ROOT), path).toBe(false);
    }
  });

  it("does not revoke for public pages, platform pages, /api or another host's paths", () => {
    for (const path of ["/r/bistro", "/r/bistro/menu", "/r/bistro/book", "/", "/api/x", "/admin"]) {
      expect(shouldRevokeManage(req(path, { ...COOKIE, ...DOC }), ROOT), path).toBe(false);
    }
  });

  it("does not revoke on a Server Action POST (not a navigation)", () => {
    expect(
      shouldRevokeManage(
        req("/r/bistro/pos", { ...COOKIE, ...DOC, "next-action": "x" }, { method: "POST" }),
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
