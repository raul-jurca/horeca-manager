import { describe, expect, it } from "vitest";
import {
  NO_FRAMING_HEADERS,
  applyNoFramingHeaders,
  isManageRequest,
  isNoFramingRequest,
} from "./no-framing";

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
      "/auth/%72eset",
      "/%61uth/reset",
      "/auth/reset.rsc",
      "/auth/reset;x=1",
      "/auth/%2572eset",
      "/auth/confirm",
      "/invite/%30b9f2c1e-4d3a-4f5b-8c7d-1e2f3a4b5c6d",
      "/invite/0B9F2C1E-4D3A-4F5B-8C7D-1E2F3A4B5C6D",
      "/%69nvite/0b9f2c1e-4d3a-4f5b-8c7d-1e2f3a4b5c6d.rsc",
      "/forgot-password",
      "/login",
      "/%66orgot-password",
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

describe("isManageRequest", () => {
  const manage = (pathname: string, host = ROOT) =>
    isManageRequest({ host, pathname, rootDomain: ROOT });
  it("matches /manage pages in every spelling and both host forms", () => {
    for (const p of [
      "/r/bistro/manage",
      "/r/bistro/manage/qr",
      "/r/bistro/manage/unlock",
      "/r/bistro/%6Danage",
      "/r/bistro/manage.rsc",
      "/r/bistro/MANAGE/qr",
      "/r/bistro/./manage",
    ]) {
      expect(manage(p), p).toBe(true);
    }
    expect(manage("/manage/qr", `bistro.${ROOT}`)).toBe(true);
    expect(manage("/%6Danage", `bistro.${ROOT}`)).toBe(true);
  });
  it("does not match other pages", () => {
    for (const p of ["/", "/r/bistro", "/r/bistro/pos", "/r/bistro/managers", "/manage"]) {
      expect(manage(p), p).toBe(false); // the root host has no /manage
    }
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
