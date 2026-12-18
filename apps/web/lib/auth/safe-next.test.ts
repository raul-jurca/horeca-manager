import { describe, expect, it } from "vitest";
import { normalizeNext, safeNext } from "./safe-next";

describe("safeNext", () => {
  it.each(["/pos", "/manage", "/pos/tables/3?x=1#a", "/", "/a%20b", "/pos?next=%2Fmanage"])(
    "accepts %s",
    (v) => expect(safeNext(v)).toBe(v),
  );

  it.each([
    ["//evil.com", "protocol-relative"],
    ["///evil.com", "triple slash"],
    ["/\\evil.com", "slash backslash"],
    ["\\\\evil.com", "backslashes"],
    ["https://evil.com", "absolute"],
    ["http://evil.com/pos", "absolute http"],
    ["javascript:alert(1)", "js scheme"],
    ["data:text/html,x", "data scheme"],
    ["pos", "no leading slash"],
    ["", "empty"],
    ["%2F%2Fevil.com", "encoded no leading slash"],
    ["/../barul-vechi/manage", "dot-dot"],
    ["/%2e%2e/x", "encoded dot-dot"],
    ["/a/./b", "dot"],
    ["/%2Fevil.com", "encoded second slash"],
    ["/%5Cevil.com", "encoded backslash"],
    ["/%252Fevil.com", "double-encoded second slash"],
    ["/%255Cevil.com", "double-encoded backslash"],
    ["/%25252F%25252Fevil.com", "triple-encoded slashes"],
    ["/%25252Fevil.com", "triple-encoded second slash"],
    ["/%2525255Cevil.com", "quadruple-encoded backslash"],
    ["/" + "%25".repeat(6) + "2Fevil.com", "nesting beyond the decode bound"],
    ["/\t/evil.com", "tab"],
    ["/\n/evil.com", "newline"],
    ["/%09/evil.com", "encoded tab"],
    ["/%0d%0aSet-Cookie:x=1", "encoded CRLF"],
    ["/a\u0000b", "NUL"],
    ["/%", "malformed escape"],
    ["/" + "a".repeat(600), "too long"],
  ])("rejects %s (%s)", (v) => expect(safeNext(v)).toBeNull());

  it.each([null, undefined, 5, {}, ["/pos"]])("rejects non-string %j", (v) =>
    expect(safeNext(v)).toBeNull(),
  );
});

describe("normalizeNext", () => {
  it("passes safe values through unchanged", () => {
    expect(normalizeNext("/manage")).toBe("/manage");
    expect(normalizeNext("/pos?t=1")).toBe("/pos?t=1");
  });

  it("repairs a double-encoded next (login?next=%252Fmanage arrives as %2Fmanage)", () => {
    expect(normalizeNext("%2Fmanage")).toBe("/manage");
    expect(normalizeNext("%2fmanage%2Fx%3Fy%3D1")).toBe("/manage/x?y=1");
  });

  it("still rejects unsafe values, repaired or not", () => {
    for (const v of ["%2F%2Fevil.com", "%2F%5Cevil.com", "%2Fa%2F..%2F..", "%2F%", "https://x.y"]) {
      expect(normalizeNext(v)).toBeNull();
    }
    expect(normalizeNext(undefined)).toBeNull();
    expect(normalizeNext(["/pos"])).toBeNull();
  });
});
