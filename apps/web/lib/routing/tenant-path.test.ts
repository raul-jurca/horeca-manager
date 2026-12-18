import { describe, expect, it } from "vitest";
import { buildTenantHref } from "./tenant-path";

const rootDomain = "example.com";
const href = (host: string | null, path: string, slug = "bistro") =>
  buildTenantHref({ slug, path, host, rootDomain });

describe("buildTenantHref", () => {
  it("is host-relative on the tenant's own subdomain", () => {
    expect(href("bistro.example.com", "/pos")).toBe("/pos");
    expect(href("bistro.example.com:3000", "/login?next=%2Fpos")).toBe("/login?next=%2Fpos");
    expect(href("bistro.example.com", "/")).toBe("/");
  });

  it("uses the path form on the apex, www and unknown hosts", () => {
    expect(href("example.com", "/pos")).toBe("/r/bistro/pos");
    expect(href("www.example.com", "/pos")).toBe("/r/bistro/pos");
    expect(href("evil.test", "/pos")).toBe("/r/bistro/pos");
    expect(href(null, "/pos")).toBe("/r/bistro/pos");
  });

  it("uses the path form when the host is another tenant's subdomain", () => {
    expect(href("other.example.com", "/pos")).toBe("/r/bistro/pos");
  });

  it("maps / to the tenant root and adds a missing leading slash", () => {
    expect(href("example.com", "/")).toBe("/r/bistro");
    expect(href("example.com", "manage")).toBe("/r/bistro/manage");
  });

  it("disables subdomain form when rootDomain is empty", () => {
    expect(
      buildTenantHref({ slug: "bistro", path: "/pos", host: "bistro.example.com", rootDomain: "" }),
    ).toBe("/r/bistro/pos");
  });
});
