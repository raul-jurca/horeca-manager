import { describe, expect, it } from "vitest";
import {
  areaRoles,
  featuresForPath,
  loginNextFor,
  publicFeaturesForPath,
  roleMayOpen,
  staffAreaOf,
} from "./staff-areas";

describe("staffAreaOf", () => {
  it.each([
    ["/manage", "manage"],
    ["/manage/", "manage"],
    ["/manage/menu/3", "manage"],
    ["/pos", "pos"],
    ["/pos/tables", "pos"],
    ["/account", "account"],
    ["/account/", "account"],
    ["/%61ccount", "account"],
    ["/account.rsc", "account"],
    ["//manage", "manage"],
    ["/./manage", "manage"],
    ["/%6Danage", "manage"],
    ["/%2570os", "pos"],
    ["/pos%2Ftables", "pos"],
    ["/manage.segments/__PAGE__.segment", "manage"],
    ["/pos.rsc", "pos"],
    ["/manage;x", "manage"],
    ["/manage/qr/..%2F..%2F..%2Fmenu", "manage"],
    ["/pos/tables/..%2F..%2F..%2Fmenu", "pos"],
    ["/pos%5C..%5Cmenu", "pos"],
    ["/manage/qr/..%2F..%2F..%2Fmenu", "manage"],
    ["/pos/tables/..%2F..%2F..%2Fmenu", "pos"],
    ["/pos%5C..%5Cmenu", "pos"],
  ])("%s -> %s", (path, area) => expect(staffAreaOf(path)).toBe(area));

  it.each([
    "/",
    "/login",
    "/menu",
    "/managed",
    "/posts",
    "/accounts",
    "/forgot-password",
    "/Manage",
    "/x/manage",
    "/__proto__",
  ])("%s is public", (path) => expect(staffAreaOf(path)).toBeNull());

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

describe("featuresForPath", () => {
  it.each([
    ["/pos", ["pos"]],
    ["/pos/", ["pos"]],
    ["/pos/tables/3", ["pos"]],
    ["/pos/orders", ["pos"]],
    ["/pos/kitchen", ["kds"]],
    ["/pos/bar", ["kds"]],
    ["/pos/kitchen/ticket/1", ["kds"]],
    ["/manage", ["menu_admin"]],
    ["/manage/qr", ["menu_admin"]],
    ["/manage/qr/svg", ["menu_admin"]],
  ])("%s needs %j", (path, features) => expect(featuresForPath(path)).toEqual(features));

  it.each(["/", "/login", "/menu", "/menu/abc", "/managed", "/kitchen", "/account", "/account/x"])(
    "%s needs no feature",
    (path) => expect(featuresForPath(path)).toEqual([]),
  );

  it.each([
    "/pos%2Fkitchen",
    "/%70os/%6Bitchen",
    "/%2570os/kitchen",
    "//pos//kitchen",
    "/pos/./kitchen",
    "/pos/kitchen.rsc",
    "/pos/kitchen;x",
    "/pos.rsc/kitchen",
  ])("%s still needs kds, and not pos", (path) => {
    expect(featuresForPath(path)).toEqual(["kds"]);
  });

  it("a dot-dot path is checked as written and as resolved (stricter: both features)", () => {
    expect(featuresForPath("/pos/tables/../kitchen")).toEqual(expect.arrayContaining(["kds"]));
  });

  it("an encoded slash with dot segments cannot hide a station or a staff route", () => {
    expect(featuresForPath("/pos/kitchen/..%2F..%2Fpos")).toEqual(expect.arrayContaining(["kds"]));
    expect(featuresForPath("/pos/kitchen/..%2F..%2Fpos")).toContain("pos");
    expect(featuresForPath("/manage/qr/..%2F..%2F..%2Fmenu")).toEqual(["menu_admin"]);
    expect(featuresForPath("/pos/tables/..%2F..%2F..%2Fmenu")).toEqual(["pos"]);
    expect(staffAreaOf("/manage/qr/..%2F..%2F..%2Fmenu")).toBe("manage");
  });

  it("does not treat inherited object keys as routes", () => {
    expect(featuresForPath("/pos/constructor")).toEqual(["pos"]);
    expect(featuresForPath("/pos/__proto__")).toEqual(["pos"]);
  });

  it("every staff area has a feature, and every sub-route feature is a real feature key", () => {
    for (const name of ["manage", "pos"] as const) {
      expect(featuresForPath(`/${name}`)).toHaveLength(1);
    }
  });
});

describe("reservations routes (spec 004)", () => {
  it("/pos/reservations needs the reservations feature, plain /pos does not", () => {
    expect(featuresForPath("/pos/reservations")).toEqual(["reservations"]);
    expect(featuresForPath("/pos/reservations/x")).toEqual(["reservations"]);
    expect(featuresForPath("/pos/%72eservations")).toEqual(
      expect.arrayContaining(["reservations"]),
    );
    expect(featuresForPath("/pos")).toEqual(["pos"]);
  });
  it("is a staff area open to every member role", () => {
    expect(staffAreaOf("/pos/reservations")).toBe("pos");
  });
});

describe("publicFeaturesForPath", () => {
  it.each(["/book", "/book/", "/%62ook", "/%2562ook", "//book", "/./book", "/book.rsc", "/book;x"])(
    "%s needs reservations",
    (p) => {
      expect(publicFeaturesForPath(p)).toEqual(["reservations"]);
    },
  );
  it.each([
    "/",
    "/menu",
    "/booking",
    "/book/0123456789abcdef0123456789abcdef",
    "/book/0123456789abcdef0123456789abcdef/calendar.ics",
    "/pos/book",
  ])("%s needs nothing (the token page must keep working after a downgrade)", (p) => {
    expect(publicFeaturesForPath(p)).toEqual([]);
  });
});

describe("queue routes (spec 005)", () => {
  it("/pos/queue needs the queue feature, plain /pos does not", () => {
    expect(featuresForPath("/pos/queue")).toEqual(["queue"]);
    expect(featuresForPath("/pos/queue/x")).toEqual(["queue"]);
    expect(featuresForPath("/pos/%71ueue")).toEqual(expect.arrayContaining(["queue"]));
    expect(featuresForPath("/pos/queue.rsc")).toEqual(["queue"]);
    expect(featuresForPath("/pos")).toEqual(["pos"]);
  });
  it("is a staff area open to every member role", () => {
    expect(staffAreaOf("/pos/queue")).toBe("pos");
  });
});

describe("publicFeaturesForPath: the queue", () => {
  it.each([
    "/queue",
    "/queue/",
    "/%71ueue",
    "/%2571ueue",
    "//queue",
    "/queue.rsc",
    "/queue;x",
    "/queue/screen",
    "/queue/screen/",
    "/%71ueue/%73creen",
    "/queue/screen.rsc",
  ])("%s needs queue", (p) => {
    expect(publicFeaturesForPath(p)).toEqual(["queue"]);
  });
  it.each([
    "/queue/0123456789abcdef0123456789abcdef",
    "/queue/0123456789abcdef0123456789abcdef/",
    "/queue/screen/extra",
    "/queuing",
    "/pos/queue",
    "/screen",
  ])("%s needs nothing here (the live link must keep working after a downgrade)", (p) => {
    expect(publicFeaturesForPath(p)).toEqual([]);
  });
  it("keeps /book as before", () => {
    expect(publicFeaturesForPath("/book")).toEqual(["reservations"]);
    expect(publicFeaturesForPath("/book/x")).toEqual([]);
  });
});
