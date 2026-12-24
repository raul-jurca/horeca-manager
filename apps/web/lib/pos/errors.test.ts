import { describe, expect, it } from "vitest";
import { POS_ERROR_CODES } from "@repo/shared";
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

  it("hides unknown and missing errors behind internal", () => {
    for (const err of [{ message: 'relation "x" does not exist' }, {}, null, undefined]) {
      expect(mapPosError(err)).toEqual({ code: "internal", message: POS_ERROR_MESSAGES.internal });
    }
  });
});
