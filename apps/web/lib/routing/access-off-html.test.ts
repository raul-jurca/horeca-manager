import { describe, expect, it } from "vitest";
import { accessOffHtml } from "./access-off-html";

describe("accessOffHtml", () => {
  it("says the access to the restaurant is off, with the two links", () => {
    const html = accessOffHtml({
      restaurant: "Bistro",
      home: "/r/bistro",
      login: "/r/bistro/login",
    });
    expect(html).toContain("Your access to Bistro is off");
    expect(html).toContain('href="/r/bistro"');
    expect(html).toContain('href="/r/bistro/login"');
  });

  it("escapes the restaurant name and the links", () => {
    const html = accessOffHtml({
      restaurant: '<script>alert("x")</script>',
      home: '/"><b>',
      login: "/l",
    });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain('"><b>');
  });
});
