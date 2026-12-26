import { describe, expect, it } from "vitest";
import { adminListHref, pageOffset, parseAdminListParams } from "./list-params";

describe("parseAdminListParams", () => {
  it("defaults to no search and page 1", () => {
    expect(parseAdminListParams({})).toEqual({
      search: "",
      page: 1,
      status: "active",
      billing: "all",
    });
  });
  it("trims the search, cuts it at 80 and takes the first of repeated values", () => {
    expect(parseAdminListParams({ q: "  bistro " }).search).toBe("bistro");
    expect(parseAdminListParams({ q: "x".repeat(200) }).search).toHaveLength(80);
    expect(parseAdminListParams({ q: ["a", "b"], page: ["3", "4"] })).toEqual({
      search: "a",
      page: 3,
      status: "active",
      billing: "all",
    });
  });
  it("falls back to page 1 for anything that is not a positive integer", () => {
    for (const page of ["0", "-1", "abc", "1.5", "", "99999999"]) {
      expect(parseAdminListParams({ page }).page).toBe(1);
    }
  });
});

describe("the status and billing filters", () => {
  it("accepts every status and billing value of the spec", () => {
    for (const status of ["active", "deactivated", "all"] as const) {
      expect(parseAdminListParams({ status }).status).toBe(status);
    }
    for (const billing of ["all", "due_soon", "overdue", "complimentary", "not_set"] as const) {
      expect(parseAdminListParams({ billing }).billing).toBe(billing);
    }
  });
  it("falls back to Active and All for a bad value", () => {
    for (const bad of ["", "ACTIVE", "ok", "deleted", "__proto__", "constructor"]) {
      const parsed = parseAdminListParams({ status: bad, billing: bad });
      expect(parsed.status).toBe("active");
      expect(parsed.billing).toBe("all");
    }
  });
  it("takes the first of a repeated value", () => {
    const parsed = parseAdminListParams({ status: ["deactivated", "all"], billing: ["overdue"] });
    expect([parsed.status, parsed.billing]).toEqual(["deactivated", "overdue"]);
  });
  it("keeps non-default filters in the link and drops the defaults", () => {
    expect(adminListHref({ search: "", page: 1, status: "active", billing: "all" })).toBe("/admin");
    expect(adminListHref({ search: "x", page: 2, status: "all", billing: "overdue" })).toBe(
      "/admin?q=x&status=all&billing=overdue&page=2",
    );
    expect(adminListHref({ search: "", page: 1, status: "deactivated", billing: "all" })).toBe(
      "/admin?status=deactivated",
    );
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
