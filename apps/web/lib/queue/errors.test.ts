import { describe, expect, it } from "vitest";
import { QUEUE_ERROR_CODES } from "@repo/shared";
import { queueCopy } from "@/lib/copy/queue";
import { mapQueueError, queueError } from "./errors";

describe("mapQueueError", () => {
  it.each(Object.keys(QUEUE_ERROR_CODES))("maps the database code %s to itself", (code) => {
    const e = mapQueueError({ message: code, details: "" });
    expect(e.code).toBe(code);
    expect(e.message.length).toBeGreaterThan(0);
  });

  it("has a copy line for every database code", () => {
    for (const code of Object.keys(QUEUE_ERROR_CODES)) {
      expect(queueCopy.errors).toHaveProperty(code);
    }
  });

  it("keeps the detail and uses the precise message for a closed queue and a limit", () => {
    expect(mapQueueError({ message: "queue_closed", details: "hours" })).toMatchObject({
      code: "queue_closed",
      detail: "hours",
      message: queueCopy.errorDetails.queue_closed!.hours,
    });
    expect(mapQueueError({ message: "limit_reached", details: "phone" }).message).toBe(
      queueCopy.errorDetails.limit_reached!.phone,
    );
  });

  it("says the table label for table_occupied (QU007)", () => {
    expect(mapQueueError({ message: "table_occupied", details: "12" })).toEqual({
      code: "table_occupied",
      message: "Table 12 is still occupied",
      detail: "12",
    });
  });

  it("names the plan for feature_not_in_plan and survives an unknown feature", () => {
    expect(mapQueueError({ message: "feature_not_in_plan", details: "queue" }).message).toContain(
      "Not in your plan",
    );
    expect(mapQueueError({ message: "feature_not_in_plan", details: "x" }).message).toBe(
      queueCopy.errors.feature_not_in_plan,
    );
  });

  it("turns anything else into internal without leaking its text", () => {
    for (const err of [
      null,
      undefined,
      {},
      { message: 'relation "queue_entries" does not exist' },
      { message: "limit_reached_x" },
      { message: "demo_plan_rate_limited" }, // a plan code these functions never raise
    ]) {
      expect(mapQueueError(err)).toEqual({ code: "internal", message: queueCopy.errors.internal });
    }
  });
});

describe("queueError", () => {
  it("ignores a detail that names an inherited property", () => {
    expect(queueError("queue_closed", "constructor").message).toBe(queueCopy.errors.queue_closed);
    expect(queueError("not_found", "__proto__").message).toBe(queueCopy.errors.not_found);
  });
  it("omits the detail when there is none", () => {
    expect(queueError("not_found")).toEqual({ code: "not_found", message: "Not found." });
  });
});
