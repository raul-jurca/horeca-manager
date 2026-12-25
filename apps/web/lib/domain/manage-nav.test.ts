import { describe, expect, it } from "vitest";
import type { Feature } from "@repo/shared";
import { MANAGE_NAV, manageNavFor } from "./manage-nav";

const paths = (features: Feature[]) => manageNavFor(features).map((e) => e.path);

describe("manageNavFor", () => {
  it("on the Menu plan shows only the pages without a POS feature", () => {
    expect(paths(["menu_admin"])).toEqual([
      "/manage",
      "/manage/menu",
      "/manage/staff",
      "/manage/qr",
      "/manage/settings",
    ]);
  });

  it("adds Activity only with the pos feature, after Staff", () => {
    expect(paths(["menu_admin"])).not.toContain("/manage/activity");
    const service = paths(["menu_admin", "pos"]);
    expect(service.indexOf("/manage/activity")).toBe(service.indexOf("/manage/staff") + 1);
  });

  it("adds Tables only with tables_admin, after Menu", () => {
    expect(paths(["menu_admin"])).not.toContain("/manage/tables");
    const withTables = paths(["menu_admin", "tables_admin"]);
    expect(withTables.indexOf("/manage/tables")).toBe(withTables.indexOf("/manage/menu") + 1);
  });

  it("adds the reservation settings only with the reservations feature", () => {
    expect(paths(["menu_admin", "pos", "reservations"])).toContain("/pos/reservations");
    expect(paths(["menu_admin", "pos", "reservations"])).not.toContain("/pos/queue");
  });

  it("adds the queue settings only with the queue feature", () => {
    expect(paths(["menu_admin", "pos", "queue"])).toContain("/pos/queue");
    expect(paths(["menu_admin", "pos", "queue"])).not.toContain("/pos/reservations");
  });

  it("keeps the configured order", () => {
    const all: Feature[] = ["menu_admin", "tables_admin", "pos", "reservations", "queue"];
    expect(paths(all)).toEqual(MANAGE_NAV.map((e) => e.path));
  });

  it("marks links out of Admin", () => {
    const out = MANAGE_NAV.filter((e) => e.leavesAdmin).map((e) => e.path);
    expect(out).toEqual(["/pos/reservations", "/pos/queue"]);
  });
});
