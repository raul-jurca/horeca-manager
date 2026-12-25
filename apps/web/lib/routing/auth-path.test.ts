import { describe, expect, it } from "vitest";
import { isAuthPath } from "./auth-path";

describe("isAuthPath", () => {
  it.each(["/auth/confirm", "/auth/reset", "/auth/reset/", "/auth/confirm/"])("accepts %s", (p) => {
    expect(isAuthPath(p)).toBe(true);
  });
  it.each([
    "/auth",
    "/auth/",
    "/auth/other",
    "/auth/reset/x",
    "/auth/../pos",
    "/auth/%2e%2e/pos",
    "/%61uth/reset",
    "/AUTH/reset",
    "//auth/reset",
    "/r/bistro/auth/reset",
    "/authx/reset",
    "/auth/reset.rsc",
    "/auth/reset;x",
  ])("refuses %s", (p) => {
    expect(isAuthPath(p)).toBe(false);
  });
});
