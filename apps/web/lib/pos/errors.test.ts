import { describe, expect, it } from "vitest";
import { PLAN_ERROR_CODES, POS_ERROR_CODES } from "@repo/shared";
import { POS_ERROR_MESSAGES, mapPosError } from "./errors";

describe("mapPosError", () => {
  it.each(Object.keys(POS_ERROR_CODES))("maps %s by message", (code) => {
    const e = mapPosError({ message: code, details: "" });
    expect(e.code).toBe(code);
    expect(e.message).toBe(POS_ERROR_MESSAGES[code as keyof typeof POS_ERROR_MESSAGES]);
    expect(e.detail).toBeUndefined();
  });

  it("has human text for stale_version", () => {
    expect(mapPosError({ message: "stale_version" }).message).toBe(
      "This order changed, refreshed.",
    );
  });

  it("keeps the machine-readable detail", () => {
    expect(mapPosError({ message: "cannot_close", details: "drafts,balance" })).toMatchObject({
      code: "cannot_close",
      detail: "drafts,balance",
    });
    expect(mapPosError({ message: "overpayment", details: "remaining_minor=250" }).detail).toBe(
      "remaining_minor=250",
    );
  });

  it.each([
    ["overpayment", "remaining_minor=250", 250],
    ["invalid_amount", "remaining_minor=18600", 18600],
    ["invalid_split", "remaining_minor=0", 0],
    ["part_amount_changed", "amount_minor=3333", 3333],
  ] as const)("reads the amount of %s from %s", (code, details, amountMinor) => {
    expect(mapPosError({ message: code, details })).toMatchObject({
      code,
      detail: details,
      amountMinor,
    });
  });

  it.each([
    ["part_already_paid", ""],
    ["already_paid", ""],
    ["split_active", ""],
    ["invalid_amount", "zero_amount"],
    ["void_payment_first", "paid_units"],
    ["part_amount_changed", "amount_minor=abc"],
    ["overpayment", "remaining_minor=99999999999999"],
  ] as const)("has no amount for %s with detail %j", (code, details) => {
    expect(mapPosError({ message: code, details }).amountMinor).toBeUndefined();
  });

  it("hides unknown and missing errors behind internal", () => {
    for (const err of [{ message: 'relation "x" does not exist' }, {}, null, undefined]) {
      expect(mapPosError(err)).toEqual({ code: "internal", message: POS_ERROR_MESSAGES.internal });
    }
  });
});

describe("plan errors (PL001-PL004)", () => {
  it("maps every plan code by message", () => {
    for (const code of Object.keys(PLAN_ERROR_CODES)) {
      expect(mapPosError({ message: code, details: "" }).code).toBe(code);
    }
  });

  it("PL001 names the lowest plan of the feature in the detail", () => {
    expect(mapPosError({ message: "feature_not_in_plan", details: "pos" })).toEqual({
      code: "feature_not_in_plan",
      message: "Not in your plan (Service)",
      detail: "pos",
    });
    expect(mapPosError({ message: "feature_not_in_plan", details: "reservations" }).message).toBe(
      "Not in your plan (Full)",
    );
  });

  it("PL001 without a usable detail falls back to a plain message", () => {
    expect(mapPosError({ message: "feature_not_in_plan", details: "" }).message).toBe(
      "Not in your plan.",
    );
    expect(mapPosError({ message: "feature_not_in_plan", details: "teleport" }).message).toBe(
      "Not in your plan.",
    );
  });

  it("PL003 says to wait", () => {
    expect(mapPosError({ message: "demo_plan_rate_limited" }).message).toBe(
      "Wait a moment before switching again",
    );
  });
});
