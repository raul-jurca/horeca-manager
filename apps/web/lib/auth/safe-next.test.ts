import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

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
