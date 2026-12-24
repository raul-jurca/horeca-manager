import { afterEach, describe, expect, it, vi } from "vitest";
import { siteUrl } from "./site-url";

afterEach(() => vi.unstubAllEnvs());

describe("siteUrl", () => {
  it("returns a valid configured origin", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.com");
    expect(siteUrl()).toBe("https://example.com");
  });

  it("accepts an origin with a port", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:4000");
    expect(siteUrl()).toBe("http://localhost:4000");
  });

  it("falls back to localhost outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(siteUrl()).toBe("http://localhost:3000");
  });

  it("throws a clear error in production when missing", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(() => siteUrl()).toThrow(/NEXT_PUBLIC_SITE_URL must be set in production/);
  });

  it.each([
    "https://example.com/",
    "https://example.com/path",
    "https://example.com?x=1",
    "ftp://example.com",
    "javascript:alert(1)",
    "example.com",
  ])("rejects %s", (value) => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", value);
    expect(() => siteUrl()).toThrow(/NEXT_PUBLIC_SITE_URL is invalid/);
  });

  it("does not fall back to localhost in production when malformed", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "nope");
    expect(() => siteUrl()).toThrow(/invalid/);
  });
});
