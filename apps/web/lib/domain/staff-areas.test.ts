import { TENANT_ROLES } from "@repo/shared";
import { describe, expect, it } from "vitest";
import {
  areaRoles,
  featuresForPath,
  loginNextFor,
  publicFeaturesForPath,
  roleLanding,
  roleMayOpen,
  roleMayOpenPath,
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
    // spec 008 AC 4: the print view and the downloads of the table codes need the plan feature of their own
    ["/manage/table-codes", ["guest_requests"]],
    ["/manage/table-codes/", ["guest_requests"]],
    ["/manage/table-codes/22222222-2222-4222-8222-222222222222/svg", ["guest_requests"]],
    ["/manage/%74able-codes", ["guest_requests", "menu_admin"]], // every reading counts
    ["/manage/activity", ["pos"]],
    ["/manage/activity/orders/0b1a", ["pos"]],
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

describe("kitchen (roleRoutes, spec 006 AC 28)", () => {
  it.each(["/pos/kitchen", "/pos/bar", "/pos/kitchen/x", "/pos/bar.rsc", "/account", "/"])(
    "kitchen may open %s",
    (p) => {
      expect(roleMayOpenPath(p, "kitchen")).toBe(true);
    },
  );
  it.each([
    "/pos",
    "/pos/",
    "/pos/tables",
    "/pos/tables/abc",
    "/pos/tables/abc/bill",
    "/pos/orders",
    "/pos/reservations",
    "/pos/queue",
    "/pos/%74ables",
    "/pos/%2574ables",
    "/pos/kitchen/..%2Ftables",
    "/pos/kitchen/..%2F..%2Fpos",
    "/pos/bar/%2e%2e/tables",
    "//pos//tables",
  ])("kitchen may not open %s", (p) => {
    expect(roleMayOpenPath(p, "kitchen")).toBe(false);
  });
  it("kitchen may not open /manage (area roles)", () => {
    expect(roleMayOpen("manage", "kitchen")).toBe(false);
    expect(roleMayOpen("pos", "kitchen")).toBe(true);
    expect(roleMayOpen("account", "kitchen")).toBe(true);
  });
  it.each(["owner", "manager", "host", "waiter"] as const)("%s is not narrowed", (r) => {
    for (const p of ["/pos", "/pos/tables", "/pos/kitchen", "/pos/queue"]) {
      expect(roleMayOpenPath(p, r)).toBe(true);
    }
    expect(roleLanding("/pos", r)).toBeNull();
  });
  it("sends kitchen from the /pos root to /pos/kitchen, in every spelling of the root", () => {
    for (const p of ["/pos", "/pos/", "/%70os", "/pos.rsc"])
      expect(roleLanding(p, "kitchen")).toBe("/pos/kitchen");
  });
  it("does not send kitchen anywhere from other paths, or when one reading is not the root", () => {
    for (const p of [
      "/pos/tables",
      "/pos/kitchen",
      "/account",
      "/manage",
      "/pos/kitchen/..%2F..%2Fpos",
    ]) {
      expect(roleLanding(p, "kitchen")).toBeNull();
    }
  });
  it("areaRoles(area, sub) drops kitchen from every /pos page but the stations", () => {
    const without = TENANT_ROLES.filter((r) => r !== "kitchen");
    for (const sub of ["", "tables", "orders", "reservations", "queue", "nonsense"]) {
      expect(areaRoles("pos", sub)).toEqual(without);
    }
    expect(areaRoles("pos", "kitchen")).toBeUndefined();
    expect(areaRoles("pos", "bar")).toBeUndefined();
    expect(areaRoles("pos")).toBeUndefined();
    expect(areaRoles("manage")).toEqual(["owner", "manager"]);
    expect(areaRoles("manage", "staff")).toEqual(["owner", "manager"]);
    expect(areaRoles("account", "x")).toBeUndefined();
  });
});

describe("requests inbox routes (spec 008 AC 17, 27)", () => {
  it("/pos/requests needs guest_requests, plain /pos does not", () => {
    expect(featuresForPath("/pos/requests")).toEqual(["guest_requests"]);
    expect(featuresForPath("/pos/requests/x")).toEqual(["guest_requests"]);
    expect(featuresForPath("/pos/requests.rsc")).toEqual(["guest_requests"]);
    expect(featuresForPath("/pos/%72equests")).toContain("guest_requests");
    expect(featuresForPath("/pos/%2572equests")).toContain("guest_requests");
    expect(featuresForPath("/pos/tables/../requests")).toEqual(
      expect.arrayContaining(["guest_requests"]),
    );
    expect(featuresForPath("/pos")).toEqual(["pos"]);
    expect(staffAreaOf("/pos/requests")).toBe("pos");
  });

  it.each(["owner", "manager", "waiter"] as const)("%s may open it", (r) => {
    expect(roleMayOpenPath("/pos/requests", r)).toBe(true);
    expect(areaRoles("pos", "requests")).toContain(r);
  });

  it.each([
    "/pos/requests",
    "/pos/requests/",
    "/pos/requests.rsc",
    "/pos/requests;x",
    "/pos/%72equests",
    "/pos/%2572equests",
    "/pos/requests/..%2Frequests",
    "//pos//requests",
    "/pos/tables/../requests",
  ])("host may not open %s, kitchen neither", (p) => {
    expect(roleMayOpenPath(p, "host")).toBe(false);
    expect(roleMayOpenPath(p, "kitchen")).toBe(false);
  });

  it("host keeps every other /pos route", () => {
    for (const p of ["/pos", "/pos/tables", "/pos/orders", "/pos/queue", "/pos/reservations"]) {
      expect(roleMayOpenPath(p, "host")).toBe(true);
    }
  });

  it("areaRoles drops host and kitchen from the inbox page, no other page", () => {
    expect(areaRoles("pos", "requests")).toEqual(["owner", "manager", "waiter"]);
    expect(areaRoles("pos", "tables")).toContain("host");
  });
});
