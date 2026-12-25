import { describe, expect, it } from "vitest";
import { isSameOrigin, safeTenantPath, tenantRelativePath } from "./return-path";

describe("safeTenantPath", () => {
  it.each(["/", "/pos", "/pos/tables?x=1", "/pos/kitchen#top", "/manage/qr"])("keeps %s", (p) => {
    expect(safeTenantPath(p)).toBe(p);
  });
  it.each([
    "",
    "pos",
    "//evil.test",
    "/\\evil.test",
    "https://evil.test",
    "javascript:alert(1)",
    "/%2F/evil.test",
    "/%5Cevil.test",
    "/a/../b",
    "/a/%2e%2e/b",
    "/x\ny",
    "/x%0d%0ay",
    "/%E0%A4%A",
    "/not-in-plan",
    "/not-in-plan/pos",
    "/not-in-plan?feature=pos",
    "/" + "a".repeat(600),
  ])("refuses %j", (p) => {
    expect(safeTenantPath(p)).toBeNull();
  });
  it("decodes once only: a double-encoded dot segment stays a literal path under the tenant", () => {
    expect(safeTenantPath("/a/%252e%252e/b")).toBe("/a/%252e%252e/b");
  });
  it("refuses non-strings", () => {
    for (const v of [undefined, null, 1, {}, ["/pos"]]) expect(safeTenantPath(v)).toBeNull();
  });
});

describe("tenantRelativePath", () => {
  it("drops the /r/<slug> prefix of the path form and keeps the query", () => {
    expect(tenantRelativePath(new URL("http://x.test/r/bistro/pos/tables?a=1"), "bistro")).toBe(
      "/pos/tables?a=1",
    );
    expect(tenantRelativePath(new URL("http://x.test/r/bistro"), "bistro")).toBe("/");
  });
  it("keeps a subdomain-form path as it is, and does not strip a longer slug", () => {
    expect(tenantRelativePath(new URL("http://bistro.x.test/pos"), "bistro")).toBe("/pos");
    expect(tenantRelativePath(new URL("http://x.test/r/bistro2/pos"), "bistro")).toBe(
      "/r/bistro2/pos",
    );
  });
});

describe("isSameOrigin", () => {
  it("matches the Origin host to the Host header, port included", () => {
    expect(isSameOrigin("http://localhost:3000", "localhost:3000")).toBe(true);
    expect(isSameOrigin("https://Bistro.Example.com", "bistro.example.com")).toBe(true);
    expect(isSameOrigin("http://localhost:3001", "localhost:3000")).toBe(false);
    expect(isSameOrigin("https://evil.test", "bistro.example.com")).toBe(false);
  });
  it("refuses a missing, null or malformed Origin or Host", () => {
    expect(isSameOrigin(null, "a.test")).toBe(false);
    expect(isSameOrigin("null", "a.test")).toBe(false);
    expect(isSameOrigin("not a url", "a.test")).toBe(false);
    expect(isSameOrigin("http://a.test", null)).toBe(false);
  });
});
