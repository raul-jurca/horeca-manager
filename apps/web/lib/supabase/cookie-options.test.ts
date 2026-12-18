import { afterEach, describe, expect, it, vi } from "vitest";
import { authCookieOptions } from "./cookie-options";

afterEach(() => vi.unstubAllEnvs());

describe("authCookieOptions", () => {
  it("strips domain and keeps the other options", () => {
    expect(authCookieOptions({ domain: "example.com", path: "/", maxAge: 5 })).toEqual({
      path: "/",
      maxAge: 5,
    });
  });

  it("is secure in production only", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(authCookieOptions({ path: "/" })).toEqual({ path: "/", secure: true });
    expect(authCookieOptions(undefined)).toEqual({ secure: true });
    vi.stubEnv("NODE_ENV", "development");
    expect(authCookieOptions({ path: "/" }).secure).toBeUndefined();
  });
});
