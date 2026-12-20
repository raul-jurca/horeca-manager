import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canonicalUrl } from "./canonical";

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.com"));
afterEach(() => vi.unstubAllEnvs());

describe("canonicalUrl", () => {
  it("builds the path form for the tenant home", () => {
    expect(canonicalUrl("bistro")).toBe("https://example.com/r/bistro");
    expect(canonicalUrl("bistro", "/")).toBe("https://example.com/r/bistro");
  });

  it("appends a tenant-relative path", () => {
    expect(canonicalUrl("bistro", "/menu")).toBe("https://example.com/r/bistro/menu");
    expect(canonicalUrl("bistro", "menu/abc")).toBe("https://example.com/r/bistro/menu/abc");
  });

  it("never uses the subdomain form", () => {
    expect(canonicalUrl("bistro", "/menu")).not.toContain("bistro.");
  });
});
