import { describe, expect, it } from "vitest";
import { RESERVATION_ERROR_CODES } from "@repo/shared";
import { reservationsCopy } from "@/lib/copy/reservations";
import { mapReservationError, reservationError } from "./errors";

describe("mapReservationError", () => {
  it.each(Object.keys(RESERVATION_ERROR_CODES))("maps %s", (code) => {
    const e = mapReservationError({ message: code, details: "d" });
    expect(e.code).toBe(code);
    expect(e.message.length).toBeGreaterThan(0);
  });
  it("maps 23P01 to slot_taken whatever the message", () => {
    expect(mapReservationError({ code: "23P01", message: "conflicting key" })).toMatchObject({
      code: "slot_taken",
      message: reservationsCopy.errors.slot_taken,
    });
  });
  it("keeps the database detail (slot reason, field)", () => {
    expect(mapReservationError({ message: "slot_unavailable", details: "full" })).toMatchObject({
      detail: "full",
    });
  });
  it("names the plan for feature_not_in_plan", () => {
    expect(
      mapReservationError({ message: "feature_not_in_plan", details: "reservations" }).message,
    ).toContain("Full");
  });
  it("hides unknown errors", () => {
    expect(mapReservationError({ message: 'relation "x" does not exist' })).toEqual(
      reservationError("internal"),
    );
    expect(mapReservationError(null)).toEqual(reservationError("internal"));
  });
  it("names the occupied table", () => {
    expect(reservationError("table_occupied", "7").message).toBe("Table 7 is still occupied");
  });
});
