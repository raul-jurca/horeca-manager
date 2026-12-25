import { describe, expect, it } from "vitest";
import { isAuthPath, isInvitePath, isPlatformPath } from "./auth-path";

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

const ID = "0b9f2c1e-4d3a-4f5b-8c7d-1e2f3a4b5c6d";

describe("isInvitePath", () => {
  it.each([`/invite/${ID}`, `/invite/${ID}/`])("accepts %s", (p) => {
    expect(isInvitePath(p)).toBe(true);
    expect(isPlatformPath(p)).toBe(true);
  });
  it.each([
    "/invite",
    "/invite/",
    "/invite/abc",
    `/invite/${ID.toUpperCase()}`,
    `/invite/${ID}/x`,
    `/invite/${ID}.rsc`,
    `/invite/${ID}%2f..`,
    `/invite/../pos`,
    `//invite/${ID}`,
    `/r/bistro/invite/${ID}`,
    `/invites/${ID}`,
  ])("refuses %s", (p) => {
    expect(isInvitePath(p)).toBe(false);
  });
});
