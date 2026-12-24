import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  requireMember: vi.fn(),
  forbidden: vi.fn(() => {
    throw new Error("FORBIDDEN");
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ forbidden: m.forbidden }));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: m.requireMember }));

import { missingFeatures, requireFeature, requireFeatureResult } from "./require-feature";

const tenant = { id: "11111111-1111-4111-8111-111111111111", slug: "bistro" };
const member = (features: string[], planCode = "service") => ({
  tenant,
  user: { id: "u", email: null },
  role: "waiter",
  planCode,
  features,
});

beforeEach(() => vi.clearAllMocks());

describe("missingFeatures", () => {
  it("is empty when the plan has the feature or any of a list", () => {
    expect(missingFeatures(["pos"], "pos")).toEqual([]);
    expect(missingFeatures(["kds"], ["pos", "kds"])).toEqual([]);
  });
  it("returns what was asked for when none is covered", () => {
    expect(missingFeatures(["menu_admin"], "pos")).toEqual(["pos"]);
    expect(missingFeatures([], ["pos", "kds"])).toEqual(["pos", "kds"]);
  });
});

describe("requireFeature", () => {
  it("returns the member (one requireMember call, role and next passed through)", async () => {
    m.requireMember.mockResolvedValue(member(["pos"]));
    const gate = await requireFeature("bistro", "pos", ["owner"], { next: "/pos" });
    expect(gate.tenant).toBe(tenant);
    expect(m.requireMember).toHaveBeenCalledTimes(1);
    expect(m.requireMember).toHaveBeenCalledWith("bistro", ["owner"], { next: "/pos" });
  });

  it("answers 403 when the plan lacks the feature", async () => {
    m.requireMember.mockResolvedValue(member(["menu_admin"], "menu"));
    await expect(requireFeature("bistro", "pos")).rejects.toThrow("FORBIDDEN");
  });

  it("lets auth failures (404, redirect, 403) through untouched, before any plan check", async () => {
    for (const e of ["NEXT_NOT_FOUND", "REDIRECT:/login", "FORBIDDEN_ROLE"]) {
      m.requireMember.mockRejectedValueOnce(new Error(e));
      await expect(requireFeature("bistro", "pos")).rejects.toThrow(e);
    }
    expect(m.forbidden).not.toHaveBeenCalled();
  });

  it("reads the plan on every call (an upgrade is seen at once)", async () => {
    m.requireMember.mockResolvedValueOnce(member([], "menu"));
    await expect(requireFeature("bistro", "pos")).rejects.toThrow("FORBIDDEN");
    m.requireMember.mockResolvedValueOnce(member(["pos"]));
    await expect(requireFeature("bistro", "pos")).resolves.toBeDefined();
    expect(m.requireMember).toHaveBeenCalledTimes(2);
  });
});

describe("requireFeatureResult", () => {
  it("returns the gate when allowed", async () => {
    m.requireMember.mockResolvedValue(member(["kds"]));
    const res = await requireFeatureResult("bistro", "kds");
    expect(res).toMatchObject({ ok: true, gate: { tenant } });
  });

  it("returns the feature and the lowest plan as a value when locked (no throw)", async () => {
    m.requireMember.mockResolvedValue(member([], "menu"));
    await expect(requireFeatureResult("bistro", "reservations")).resolves.toEqual({
      ok: false,
      denied: { feature: "reservations", plan: "full" },
    });
    expect(m.forbidden).not.toHaveBeenCalled();
  });

  it("still throws for auth failures", async () => {
    m.requireMember.mockRejectedValue(new Error("FORBIDDEN"));
    await expect(requireFeatureResult("bistro", "pos")).rejects.toThrow("FORBIDDEN");
  });
});
