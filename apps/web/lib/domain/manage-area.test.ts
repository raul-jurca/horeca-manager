import { describe, expect, it } from "vitest";
import { managePageOf, safeManageNext } from "./manage-area";

describe("managePageOf", () => {
  it("is null outside /manage", () => {
    for (const p of ["/", "/pos", "/menu", "/managers", "/pos/manage"]) {
      expect(managePageOf(p), p).toBeNull();
    }
  });

  it("is `unlock` only for the exact spelling", () => {
    expect(managePageOf("/manage/unlock")).toBe("unlock");
    expect(managePageOf("/manage/unlock/")).toBe("unlock");
  });

  it("is `area` for everything else under /manage", () => {
    for (const p of ["/manage", "/manage/", "/manage/qr", "/manage/qr/svg", "/manage/unlock/x"]) {
      expect(managePageOf(p), p).toBe("area");
    }
  });

  it("fails closed on encoding tricks: the strictest reading wins", () => {
    for (const p of [
      "/%6Danage",
      "/%6Danage/unlock/x",
      "/manage/unlock.rsc",
      "/manage/unlock;x",
      "/manage/Unlock",
      "/manage/%75nlock/x",
      "/MANAGE/qr",
      "/manage/unlock/..%2Fqr",
      "/manage/unlock/../qr",
      "/manage//qr",
    ]) {
      expect(managePageOf(p), p).toBe("area");
    }
  });
});

describe("safeManageNext", () => {
  it("accepts /manage pages with their query", () => {
    expect(safeManageNext("/manage")).toBe("/manage");
    expect(safeManageNext("/manage/qr")).toBe("/manage/qr");
    expect(safeManageNext("/manage/menu?tab=2")).toBe("/manage/menu?tab=2");
  });

  it("rejects everything else", () => {
    for (const v of [
      null,
      undefined,
      "",
      "/pos",
      "/account",
      "/manage/unlock",
      "/manage/unlock?next=/manage",
      "//evil.com/manage",
      "https://evil.com/manage",
      "/\\evil.com",
      "/managers",
      "/manage/../pos",
      "/%6Danage/unlock",
    ]) {
      expect(safeManageNext(v), String(v)).toBeNull();
    }
  });
});
