import { describe, expect, it } from "vitest";
import {
  adminPageOf,
  adminRedirectPath,
  isAdminReturnPath,
  isAdminSubdomainHost,
  isRootHost,
} from "./admin-area";

describe("adminPageOf", () => {
  it.each([
    ["/admin", "area"],
    ["/admin/", "area"],
    ["/admin/tenants/abc", "area"],
    ["/admin/login", "login"],
    ["/admin/login/", "login"],
    ["/admin/reauth", "reauth"],
    ["/admin/forgot-password", "login"],
    ["/admin/account", "area"],
    ["//admin", "area"],
    ["/./admin", "area"],
    ["/foo/../admin", "area"],
  ])("%s -> %s", (path, page) => expect(adminPageOf(path)).toBe(page));

  it.each([
    "/%61dmin",
    "/%61dmin/tenants",
    "/%2561dmin",
    "/admin;x",
    "/admin.rsc",
    "/admin.segments/_tree",
    "/ADMIN",
    "/Admin/tenants",
    "/admin%2Ftenants",
    "/foo/..%2fadmin",
    "/%5cadmin",
    "/admin/..%2f..%2fadmin",
  ])("%s fails closed (gated as the area)", (path) => expect(adminPageOf(path)).toBe("area"));

  it.each([
    "/admin/login.rsc",
    "/admin/login;x",
    "/admin/LOGIN",
    "/admin/login/x",
    "/admin;x/login",
    "/admin/%6Cogin",
    "/admin/login/..%2freauth",
  ])("%s is never treated as the open login page", (path) =>
    expect(adminPageOf(path)).toBe("area"),
  );

  it("the strictest reading wins over the open ones", () => {
    expect(adminPageOf("/%61dmin/login")).toBe("login"); // exactly the login page once decoded
    expect(adminPageOf("/admin/reauth")).toBe("reauth");
  });

  it.each(["/", "/r/bistro", "/r/bistro/admin", "/administrator", "/api/admin", "/menu/admin"])(
    "%s is not admin",
    (path) => expect(adminPageOf(path)).toBeNull(),
  );
});

describe("isAdminReturnPath", () => {
  it("accepts admin pages with a query, rejects login, reauth and other areas", () => {
    expect(isAdminReturnPath("/admin")).toBe(true);
    expect(isAdminReturnPath("/admin/tenants/x?y=1")).toBe(true);
    expect(isAdminReturnPath("/admin/login")).toBe(false);
    expect(isAdminReturnPath("/admin/forgot-password")).toBe(false);
    expect(isAdminReturnPath("/admin/account")).toBe(true);
    expect(isAdminReturnPath("/admin/reauth?next=/admin")).toBe(false);
    expect(isAdminReturnPath("/r/bistro/manage")).toBe(false);
    expect(isAdminReturnPath("/")).toBe(false);
  });
});

describe("hosts", () => {
  it("isRootHost ignores port and case, and never matches an empty root", () => {
    expect(isRootHost("localhost:3160", "localhost:3000")).toBe(true);
    expect(isRootHost("Example.com", "example.com")).toBe(true);
    expect(isRootHost("www.example.com", "example.com")).toBe(false);
    expect(isRootHost("bistro.example.com", "example.com")).toBe(false);
    expect(isRootHost("evil.com", "example.com")).toBe(false);
    expect(isRootHost(null, "example.com")).toBe(false);
    expect(isRootHost("example.com", "")).toBe(false);
  });
  it("isAdminSubdomainHost matches exactly admin.<root>", () => {
    expect(isAdminSubdomainHost("admin.localhost:3160", "localhost:3000")).toBe(true);
    expect(isAdminSubdomainHost("ADMIN.example.com", "example.com")).toBe(true);
    expect(isAdminSubdomainHost("a.admin.example.com", "example.com")).toBe(false);
    expect(isAdminSubdomainHost("admin.evil.com", "example.com")).toBe(false);
    expect(isAdminSubdomainHost("example.com", "example.com")).toBe(false);
  });
});

describe("adminRedirectPath", () => {
  it.each([
    ["/", "/admin"],
    ["/admin", "/admin"],
    ["/login", "/admin/login"],
    ["/admin/login", "/admin/login"],
    ["/a/../../b", "/admin/b"],
    ["//evil.com", "/admin/evil.com"],
    ["/%2f%2fevil.com", "/admin/evil.com"],
  ])("%s -> %s", (path, out) => expect(adminRedirectPath(path)).toBe(out));
});
