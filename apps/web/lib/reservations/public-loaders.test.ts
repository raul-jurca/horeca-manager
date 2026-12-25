import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: () => ({ rpc: m.rpc }) }));

import { getAvailability, getPublicConfig, lookupReservation } from "./public-loaders";

const TOKEN = "0123456789abcdef0123456789abcdef";
const lookupRow = {
  starts_at: "2027-01-10T18:00:00+00:00",
  ends_at: "2027-01-10T20:00:00+00:00",
  party: 4,
  first_name: "Ana",
  status: "booked",
  restaurant_name: "Bistro",
  restaurant_phone: null,
};
beforeEach(() => vi.clearAllMocks());

describe("lookupReservation", () => {
  it("returns only the allowed fields", async () => {
    m.rpc.mockResolvedValue({
      data: [{ ...lookupRow, phone: "+4072", email: "a@b.co", note: "n", id: "x" }],
      error: null,
    });
    const row = await lookupReservation("bistro", TOKEN);
    expect(row).toEqual(lookupRow);
    expect(m.rpc).toHaveBeenCalledWith("reservation_lookup", { p_slug: "bistro", p_token: TOKEN });
  });
  it("is null for a malformed token or slug without calling the database", async () => {
    expect(await lookupReservation("bistro", "nope")).toBeNull();
    expect(await lookupReservation("Bad Slug", TOKEN)).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("is null for not_found (unknown token and another tenant's token look the same)", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "not_found", details: "" } });
    expect(await lookupReservation("bistro", TOKEN)).toBeNull();
  });
  it("throws on an infrastructure error, which is not a 404", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "connection reset" } });
    await expect(lookupReservation("bistro", TOKEN)).rejects.toThrow();
  });
});

describe("getPublicConfig / getAvailability", () => {
  it("returns the plan error as a value", async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { message: "feature_not_in_plan", details: "reservations" },
    });
    expect(await getPublicConfig("bistro")).toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan" },
    });
  });
  it("maps booking_closed on availability", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "booking_closed", details: "" } });
    expect(await getAvailability("bistro", { day: "2027-01-10", party: 2 })).toMatchObject({
      ok: false,
      error: { code: "booking_closed" },
    });
  });
  it("rejects a bad query before the database", async () => {
    expect(await getAvailability("bistro", { day: "x", party: 2 })).toMatchObject({ ok: false });
    expect(await getAvailability("bistro", { day: "2027-01-10", party: 100 })).toMatchObject({
      ok: false,
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("returns the slots with their reasons and nothing else", async () => {
    m.rpc.mockResolvedValue({
      data: [
        {
          starts_at: "2027-01-10T18:00:00+00:00",
          local_time: "20:00",
          available: false,
          reason: "too_soon",
          table_id: "leak",
        },
      ],
      error: null,
    });
    const res = await getAvailability("bistro", { day: "2027-01-10", party: 2 });
    expect(res).toEqual({
      ok: true,
      data: [
        {
          starts_at: "2027-01-10T18:00:00+00:00",
          local_time: "20:00",
          available: false,
          reason: "too_soon",
        },
      ],
    });
  });
});
