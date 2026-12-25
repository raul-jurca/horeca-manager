import { describe, expect, it } from "vitest";
import { NO_FRAMING_HEADERS, applyNoFramingHeaders, isNoFramingRequest } from "./no-framing";

const ROOT = "example.test";
const on = (pathname: string, host = ROOT) =>
  isNoFramingRequest({ host, pathname, rootDomain: ROOT });

describe("isNoFramingRequest", () => {
  it("covers every staff area in the path form", () => {
    for (const p of [
      "/r/bistro/manage",
      "/r/bistro/manage/unlock",
      "/r/bistro/manage/qr",
      "/r/bistro/pos",
      "/r/bistro/pos/queue",
      "/r/bistro/account",
    ]) {
      expect(on(p), p).toBe(true);
    }
  });

  it("covers the subdomain form", () => {
    for (const p of ["/manage", "/manage/unlock", "/pos/tables", "/account", "/login"]) {
      expect(on(p, `bistro.${ROOT}`), p).toBe(true);
    }
  });

  it("covers /admin, the password pages and the invite and reset pages", () => {
    for (const p of [
      "/admin",
      "/admin/login",
      "/admin/tenants",
      "/r/bistro/login",
      "/r/bistro/forgot-password",
      "/auth/reset",
      "/invite/0b9f2c1e-4d3a-4f5b-8c7d-1e2f3a4b5c6d",
    ]) {
      expect(on(p), p).toBe(true);
    }
  });

  it("covers encoded, dotted and suffixed spellings of a staff path", () => {
    for (const p of [
      "/r/bistro/%6Danage",
      "/r/bistro/%6danage/unlock",
      "/r/bistro/%2570os",
      "/r/bistro/manage.rsc",
      "/r/bistro/manage;x=1/qr",
      "/r/bistro/./manage",
      "/r/bistro/public/../manage",
      "/r/bistro/menu/..%2Fmanage",
      "/r/bistro/MANAGE",
      "/%61dmin",
      "/ADMIN/tenants",
      "/r/bistro/%6Cogin",
    ]) {
      expect(on(p), p).toBe(true);
    }
    expect(on("/manage/%6Dr", `bistro.${ROOT}`)).toBe(true);
    expect(on("/%6Danage", `bistro.${ROOT}`)).toBe(true);
  });

  it("leaves public pages alone", () => {
    for (const p of [
      "/",
      "/r/bistro",
      "/r/bistro/menu",
      "/r/bistro/menu/abc",
      "/r/bistro/book",
      "/r/bistro/queue/screen",
      "/r/bistro/managers",
      "/menu",
      "/api/manage/stay",
    ]) {
      expect(on(p), p).toBe(false);
    }
    expect(on("/menu", `bistro.${ROOT}`)).toBe(false);
  });
});

describe("applyNoFramingHeaders", () => {
  it("sets frame-ancestors 'none' and X-Frame-Options DENY", () => {
    const res = { headers: new Headers() };
    applyNoFramingHeaders(res);
    expect(res.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(Object.keys(NO_FRAMING_HEADERS)).toHaveLength(2);
  });
});
