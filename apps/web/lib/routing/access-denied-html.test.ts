import { describe, expect, it } from "vitest";
import { accessDeniedHtml } from "./access-denied-html";

describe("accessDeniedHtml", () => {
  it("has the access-denied copy and both links", () => {
    const html = accessDeniedHtml({ home: "/r/bistro", login: "/r/bistro/login" });
    expect(html).toContain("have access to this page");
    expect(html).toContain('href="/r/bistro"');
    expect(html).toContain('href="/r/bistro/login"');
    expect(html).toContain('<meta name="robots" content="noindex">');
  });

  it("takes a custom label for the first link, escaped", () => {
    const html = accessDeniedHtml({ home: "/", login: "/admin/login", homeLabel: "Home <b>" });
    expect(html).toContain("Home &#60;b&#62;");
    expect(html).not.toContain("Go to the restaurant page");
  });

  it("escapes hrefs", () => {
    const html = accessDeniedHtml({ home: '/"><script>x</script>', login: "/a&b" });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&amp;".replace("&amp;", "&#38;"));
  });
});
