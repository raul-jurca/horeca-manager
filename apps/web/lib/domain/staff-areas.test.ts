import { describe, expect, it } from "vitest";
import { areaRoles, loginNextFor, roleMayOpen, staffAreaOf } from "./staff-areas";

describe("staffAreaOf", () => {
  it.each([
    ["/manage", "manage"],
    ["/manage/", "manage"],
    ["/manage/menu/3", "manage"],
    ["/pos", "pos"],
    ["/pos/tables", "pos"],
    ["//manage", "manage"],
    ["/./manage", "manage"],
    ["/%6Danage", "manage"],
    ["/%2570os", "pos"],
    ["/pos%2Ftables", "pos"],
    ["/manage.segments/__PAGE__.segment", "manage"],
    ["/pos.rsc", "pos"],
    ["/manage;x", "manage"],
  ])("%s -> %s", (path, area) => expect(staffAreaOf(path)).toBe(area));

  it.each(["/", "/login", "/menu", "/managed", "/posts", "/Manage", "/x/manage", "/__proto__"])(
    "%s is public",
    (path) => expect(staffAreaOf(path)).toBeNull(),
  );

  it("does not throw on malformed escapes", () => {
    expect(staffAreaOf("/%E0%A4%A")).toBeNull();
    expect(staffAreaOf("/manage%")).toBeNull(); // Next answers 400 for malformed escapes
  });
});

describe("roleMayOpen / areaRoles", () => {
  it("manage is owner + manager only", () => {
    expect(roleMayOpen("manage", "owner")).toBe(true);
    expect(roleMayOpen("manage", "manager")).toBe(true);
    expect(roleMayOpen("manage", "waiter")).toBe(false);
    expect(areaRoles("manage")).toEqual(["owner", "manager"]);
  });

  it("pos is open to every member", () => {
    expect(roleMayOpen("pos", "waiter")).toBe(true);
    expect(areaRoles("pos")).toBeUndefined();
  });
});

describe("loginNextFor", () => {
  it("returns the raw path + query, never pre-encoded", () => {
    expect(loginNextFor("/manage", "")).toBe("/manage");
    expect(loginNextFor("/pos/tables", "?t=1")).toBe("/pos/tables?t=1");
    expect(loginNextFor("manage", "")).toBe("/manage");
  });
});
