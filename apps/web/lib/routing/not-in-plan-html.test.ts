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

  it("has a lang, a title naming the feature, a landmark, no script, and a 44px target", () => {
    const html = notInPlanHtml({ feature: "reservations", home: "/r/bistro" });
    expect(html).toContain('<html lang="en">');
    expect(html).toContain("<title>Not in your plan: Reservations</title>");
    expect(html).toContain("<main>");
    expect(html).toContain("<h1>Not in your plan</h1>");
    expect(html).toContain("Reservations is included in the Full plan");
    expect(html).toContain("min-height:44px");
    expect(html).not.toContain("<script");
  });

  it("adds a second link to a screen the plan includes", () => {
    const html = notInPlanHtml({
      feature: "pos",
      home: "/r/bistro",
      alternative: { href: "/r/bistro/pos/kitchen", label: "Open the kitchen display" },
    });
    expect(html).toContain('href="/r/bistro/pos/kitchen"');
    expect(html).toContain(">Open the kitchen display<");
    expect(html).toContain('href="/r/bistro"');
  });

  it("escapes the link", () => {
    expect(notInPlanHtml({ feature: "pos", home: '"><script>' })).not.toContain("<script>");
  });
});
