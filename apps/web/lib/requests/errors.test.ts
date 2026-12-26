import { describe, expect, it } from "vitest";
import { requestsCopy } from "@/lib/copy/requests";
import { mapRequestsError } from "./errors";

describe("mapRequestsError", () => {
  it.each([
    "forbidden",
    "invalid_input",
    "stale_version",
    "invalid_transition",
    "not_found",
    "order_not_open",
    "invalid_assignee",
  ] as const)("maps %s by message", (code) => {
    const e = mapRequestsError({ message: code, details: "" });
    expect(e.code).toBe(code);
    expect(e.message).toBe(requestsCopy.errors[code]);
    expect(e.detail).toBeUndefined();
  });

  it("names the taker on GR004 already_taken", () => {
    expect(mapRequestsError({ message: "already_taken", details: "Wanda" })).toEqual({
      code: "already_taken",
      message: "Already taken by Wanda.",
      detail: "Wanda",
    });
  });

  it("copes with a taker who has no name", () => {
    expect(mapRequestsError({ message: "already_taken", details: "" }).message).toBe(
      "Someone already took it.",
    );
  });

  it("names the plan on feature_not_in_plan", () => {
    const e = mapRequestsError({ message: "feature_not_in_plan", details: "guest_requests" });
    expect(e.code).toBe("feature_not_in_plan");
    expect(e.message).toMatch(/Full/);
  });

  it("hides anything it does not know", () => {
    expect(mapRequestsError({ message: 'relation "x" does not exist' })).toMatchObject({
      code: "internal",
    });
    expect(mapRequestsError(null).code).toBe("internal");
  });
});
