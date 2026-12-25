import { describe, expect, it } from "vitest";
import { safeAdminNext } from "./admin-next";

describe("safeAdminNext", () => {
  it.each(["/admin", "/admin/tenants/abc", "/admin/tenants/abc?x=1"])("keeps %s", (v) =>
    expect(safeAdminNext(v)).toBe(v),
  );
  it.each([
    "//evil.com",
    "/\\evil.com",
    "https://evil.com/admin",
    "/r/bistro/manage",
    "/admin/login",
    "/admin/reauth",
    "/admin/../r/x",
    "/",
    "",
    undefined,
    42,
  ])("drops %s", (v) => expect(safeAdminNext(v)).toBeNull());
  it("repairs a double-encoded value", () => expect(safeAdminNext("%2Fadmin")).toBe("/admin"));
});
