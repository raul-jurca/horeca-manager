import { describe, expect, it } from "vitest";
import { confirmNext } from "./confirm-next";

const ORIGINS = ["http://localhost:3000", "https://bistro.example.com"];
const ID = "0b1f6c1e-3d3a-4c55-9a53-0d9e2f4f7a10";

describe("confirmNext", () => {
  it.each([
    ["/auth/reset", "/auth/reset"],
    [`/invite/${ID}`, `/invite/${ID}`],
    ["http://localhost:3000/auth/reset", "/auth/reset"],
    [`https://bistro.example.com/invite/${ID}`, `/invite/${ID}`],
  ])("allows %s", (input, expected) => {
    expect(confirmNext(input, ORIGINS)).toBe(expected);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["root", "/"],
    ["other page", "/pos"],
    ["admin", "/admin"],
    ["a longer path under an allowed one", "/auth/reset/x"],
    ["a query on an allowed path", "/auth/reset?x=1"],
    ["a fragment", "/auth/reset#x"],
    ["trailing slash", "/auth/reset/"],
    ["upper-case id", `/invite/${ID.toUpperCase()}`],
    ["not a uuid", "/invite/123"],
    ["protocol-relative", "//evil.example/auth/reset"],
    ["protocol-relative to own host", "//localhost:3000/auth/reset"],
    ["slash backslash", "/\\evil.example"],
    ["backslash", "/auth\\reset"],
    ["another origin", "https://evil.example/auth/reset"],
    ["own host as userinfo", "https://localhost:3000@evil.example/auth/reset"],
    ["credentials on own origin", "http://user:pw@localhost:3000/auth/reset"],
    ["origin with a prefix of ours", "http://localhost:30001/auth/reset"],
    ["subdomain of ours", "https://evil.bistro.example.com/auth/reset"],
    ["javascript scheme", "javascript:alert(1)"],
    ["data scheme", "data:text/html,x"],
    ["encoded slash", "%2Fauth%2Freset"],
    ["encoded path", "/auth%2Freset"],
    ["encoded protocol-relative", "/%2Fevil.example"],
    ["double encoded", "/%252Fauth/reset"],
    ["encoded dot segments", `/invite/%2e%2e/auth/reset`],
    ["dot segments", "/invite/../pos"],
    ["tab inside", "/auth/re\tset"],
    ["newline before host", "/\n/evil.example"],
    ["control character", "/auth/reset\u0000"],
    ["very long", `/auth/reset${"a".repeat(600)}`],
    ["an object", { toString: (): string => "/auth/reset" }],
  ])("falls back to / for %s", (_name, input) => {
    expect(confirmNext(input, ORIGINS)).toBe("/");
  });
});
