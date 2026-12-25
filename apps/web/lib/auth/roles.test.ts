import { TENANT_ROLES } from "@repo/shared";
import { describe, expect, it } from "vitest";
import { homePathForRole } from "./roles";

describe("homePathForRole", () => {
  it("sends owner and manager to /manage, kitchen to its display, the rest to /pos", () => {
    expect(Object.fromEntries(TENANT_ROLES.map((r) => [r, homePathForRole(r)]))).toEqual({
      owner: "/manage",
      manager: "/manage",
      waiter: "/pos",
      host: "/pos",
      kitchen: "/pos/kitchen",
    });
  });
});
