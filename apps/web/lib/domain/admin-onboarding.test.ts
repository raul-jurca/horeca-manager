import { describe, expect, it } from "vitest";
import type { AdminPlanUsageRow } from "@repo/shared";
import { inviteActions, planWarning, slugFromName, slugProblem } from "./admin-onboarding";

describe("slugProblem", () => {
  it("accepts a good slug", () => {
    expect(slugProblem("run-xyz")).toBeNull();
    expect(slugProblem("a1b-c2")).toBeNull();
  });
  it("names the problem", () => {
    expect(slugProblem("")).toBe("empty");
    expect(slugProblem("ab")).toBe("too_short");
    expect(slugProblem("a".repeat(41))).toBe("too_long");
    for (const bad of ["Run-xyz", "run_xyz", "-run", "run-", "run--xyz", "run xyz"]) {
      expect(slugProblem(bad)).toBe("format");
    }
  });
  it("flags reserved slugs and the e2e- prefix", () => {
    for (const s of ["www", "api", "admin", "dashboard", "demo", "auth", "login", "e2e-test"]) {
      expect(slugProblem(s)).toBe("reserved");
    }
    expect(slugProblem("r")).toBe("too_short"); // reserved, but too short to be asked first
  });
});

describe("slugFromName", () => {
  it("proposes a slug", () => {
    expect(slugFromName("Bistro La Mară")).toBe("bistro-la-mara");
    expect(slugFromName("  Run  XYZ! ")).toBe("run-xyz");
    expect(slugFromName("!!!")).toBe("");
    expect(slugFromName("a".repeat(60))).toHaveLength(40);
  });
});

describe("inviteActions", () => {
  const none = { send: false, resend: false, revoke: false, reissue: false };
  it("an unsent invite can be sent, a sent one resent, both revoked and re-issued", () => {
    expect(inviteActions("open_unsent")).toEqual({
      ...none,
      send: true,
      revoke: true,
      reissue: true,
    });
    expect(inviteActions("open_sent")).toEqual({
      ...none,
      resend: true,
      revoke: true,
      reissue: true,
    });
  });
  it("an expired one can only be re-issued, closed ones nothing", () => {
    expect(inviteActions("expired")).toEqual({ ...none, reissue: true });
    expect(inviteActions("accepted")).toEqual(none);
    expect(inviteActions("revoked")).toEqual(none);
  });
});

describe("planWarning", () => {
  const row = (over: Partial<AdminPlanUsageRow>): AdminPlanUsageRow => ({
    plan_code: "menu",
    plan_name: "Menu",
    sort_order: 1,
    max_staff: 2,
    max_areas: 1,
    staff_count: 3,
    area_count: 2,
    is_current: false,
    ...over,
  });
  it("lists every exceeded limit with usage and limit", () => {
    expect(planWarning([row({})], "menu")).toEqual([
      { kind: "staff", count: 3, max: 2 },
      { kind: "areas", count: 2, max: 1 },
    ]);
  });
  it("is empty within limits, with unlimited plans and for an unknown plan", () => {
    expect(planWarning([row({ staff_count: 2, area_count: 1 })], "menu")).toEqual([]);
    expect(planWarning([row({ max_staff: null, max_areas: null })], "menu")).toEqual([]);
    expect(planWarning([row({})], "full")).toEqual([]);
  });
});
