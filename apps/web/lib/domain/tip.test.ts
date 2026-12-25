import { DEFAULT_MONEY_FORMAT } from "@repo/shared";
import { describe, expect, it } from "vitest";
import { resolveTip } from "./tip";

const F = DEFAULT_MONEY_FORMAT;
const tip = (c: Parameters<typeof resolveTip>[0], text = "", amount = 18600) =>
  resolveTip(c, text, amount, F, F.currency);

describe("resolveTip", () => {
  it("is 0 for None", () => expect(tip("none")).toEqual({ ok: true, tipMinor: 0 }));
  it("computes 5% and 10% from the amount, rounded half up", () => {
    expect(tip("five", "", 18600)).toEqual({ ok: true, tipMinor: 930 });
    expect(tip("ten", "", 2005)).toEqual({ ok: true, tipMinor: 201 });
  });
  it("follows the amount for a percentage, and keeps Custom as typed", () => {
    expect(tip("ten", "", 10000)).toEqual({ ok: true, tipMinor: 1000 });
    expect(tip("ten", "", 5000)).toEqual({ ok: true, tipMinor: 500 });
    expect(tip("custom", "14", 5000)).toEqual({ ok: true, tipMinor: 1400 });
    expect(tip("custom", "14", 10000)).toEqual({ ok: true, tipMinor: 1400 });
  });
  it("refuses a Custom tip that is empty, negative or not a number", () => {
    for (const bad of ["", "-5", "abc", "1,2,3"]) {
      expect(tip("custom", bad)).toEqual({ ok: false, reason: "invalid" });
    }
  });
  it("refuses a Custom tip above the cap", () => {
    expect(tip("custom", "10000,01")).toEqual({ ok: false, reason: "too_high" });
    expect(tip("custom", "10000")).toEqual({ ok: true, tipMinor: 1_000_000 });
  });
});
