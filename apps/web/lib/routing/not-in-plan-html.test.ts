import { describe, expect, it } from "vitest";
import { FEATURES, PLAN_NAMES, lowestPlanFor } from "@repo/shared";
import { notInPlanHtml } from "./not-in-plan-html";

describe("notInPlanHtml", () => {
  it.each(FEATURES)("names the lowest plan for %s and links back", (feature) => {
    const html = notInPlanHtml({ feature, home: "/r/bistro" });
    expect(html).toContain("Not in your plan");
    expect(html).toContain(`>${PLAN_NAMES[lowestPlanFor(feature)]}<`);
    expect(html).toContain('href="/r/bistro"');
  });

  it("escapes the link", () => {
    expect(notInPlanHtml({ feature: "pos", home: '"><script>' })).not.toContain("<script>");
  });
});
