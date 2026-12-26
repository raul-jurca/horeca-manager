import { describe, expect, it } from "vitest";
import {
  PROXY_REWRITE_HEADER,
  cameThroughProxyRewrite,
  stripProxyMark,
  withProxyMark,
} from "./proxy-rewrite-mark";

describe("the proxy rewrite mark (issue #238)", () => {
  it("is set only to 1, and read only as 1", () => {
    const marked = withProxyMark(new Headers({ accept: "text/html" }));
    expect(cameThroughProxyRewrite({ headers: marked })).toBe(true);
    expect(marked.get("accept")).toBe("text/html");
    for (const value of ["", "0", "true", "1,1", "yes"]) {
      expect(
        cameThroughProxyRewrite({ headers: new Headers({ [PROXY_REWRITE_HEADER]: value }) }),
        `"${value}"`,
      ).toBe(false);
    }
    expect(cameThroughProxyRewrite({ headers: new Headers() })).toBe(false);
  });

  it("strips a forged mark, whatever its case, and leaves the other headers", () => {
    const incoming = new Headers({ "X-HM-Proxy-Rewrite": "1", cookie: "a=b" });
    stripProxyMark(incoming);
    expect(incoming.has(PROXY_REWRITE_HEADER)).toBe(false);
    expect(incoming.get("cookie")).toBe("a=b");
  });

  it("withProxyMark leaves its input alone", () => {
    const input = new Headers();
    withProxyMark(input);
    expect(input.has(PROXY_REWRITE_HEADER)).toBe(false);
  });
});
