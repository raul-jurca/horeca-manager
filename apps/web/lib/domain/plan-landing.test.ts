import { describe, expect, it } from "vitest";
import { planLanding } from "./plan-landing";

describe("planLanding", () => {
  it("prefers the POS", () => {
    expect(planLanding(["pos", "kds"])?.path).toBe("/pos");
  });
  it("falls back to the kitchen display", () => {
    expect(planLanding(["kds"])?.path).toBe("/pos/kitchen");
  });
  it("is null when neither is in the plan", () => {
    expect(planLanding(["public_page", "menu_admin"])).toBeNull();
  });
});
