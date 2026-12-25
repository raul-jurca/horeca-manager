import { describe, expect, it } from "vitest";
import { adminListHref, pageOffset, parseAdminListParams } from "./list-params";

describe("parseAdminListParams", () => {
  it("defaults to no search and page 1", () => {
    expect(parseAdminListParams({})).toEqual({ search: "", page: 1 });
  });
  it("trims the search, cuts it at 80 and takes the first of repeated values", () => {
    expect(parseAdminListParams({ q: "  bistro " }).search).toBe("bistro");
    expect(parseAdminListParams({ q: "x".repeat(200) }).search).toHaveLength(80);
    expect(parseAdminListParams({ q: ["a", "b"], page: ["3", "4"] })).toEqual({
      search: "a",
      page: 3,
    });
  });
  it("falls back to page 1 for anything that is not a positive integer", () => {
    for (const page of ["0", "-1", "abc", "1.5", "", "99999999"]) {
      expect(parseAdminListParams({ page }).page).toBe(1);
    }
  });
});

describe("pageOffset and adminListHref", () => {
  it("is 50 rows per page", () => {
    expect(pageOffset(1)).toBe(0);
    expect(pageOffset(3)).toBe(100);
  });
  it("leaves the defaults out of the link", () => {
    expect(adminListHref({ search: "", page: 1 })).toBe("/admin");
    expect(adminListHref({ search: "a b", page: 2 })).toBe("/admin?q=a+b&page=2");
  });
});
