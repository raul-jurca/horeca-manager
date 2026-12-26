import { describe, expect, it } from "vitest";
import { tenantClosedHtml, tenantOffHtml } from "./tenant-state-html";

describe("tenantOffHtml", () => {
  it("says the restaurant is deactivated and to contact the platform administrator", () => {
    const html = tenantOffHtml({ restaurant: "Bistro" });
    expect(html).toContain(
      "Bistro is deactivated on this platform. Contact the platform administrator.",
    );
    expect(html).toContain('name="robots" content="noindex"');
  });
  it("escapes the restaurant name", () => {
    const html = tenantOffHtml({ restaurant: '<script>alert("x")</script>' });
    expect(html).not.toContain("<script>");
  });
});

describe("tenantClosedHtml", () => {
  it("says the restaurant is temporarily closed and what is paused", () => {
    const html = tenantClosedHtml({ restaurant: "Bistro" });
    expect(html).toContain(
      "Bistro is temporarily closed. Online menu, booking and queue are paused.",
    );
  });
  it("carries no link and no tenant data but the name", () => {
    const html = tenantClosedHtml({ restaurant: "Bistro" });
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("tel:");
  });
  it("escapes the restaurant name", () => {
    expect(tenantClosedHtml({ restaurant: "<b>&" })).not.toContain("<b>");
  });
});
