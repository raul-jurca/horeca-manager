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

  it("escapes hrefs", () => {
    const html = accessDeniedHtml({ home: '/"><script>x</script>', login: "/a&b" });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&amp;".replace("&amp;", "&#38;"));
  });
});
