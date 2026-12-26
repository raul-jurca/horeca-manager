import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ lookupReservation: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/reservations/public-loaders", () => ({ lookupReservation: m.lookupReservation }));

import { GET } from "./route";

const TOKEN = "0123456789abcdef0123456789abcdef";
const ctx = (token = TOKEN) => ({ params: Promise.resolve({ tenant: "bistro", token }) });
const booking = {
  starts_at: "2027-01-10T18:00:00+00:00",
  ends_at: "2027-01-10T20:00:00+00:00",
  party: 4,
  first_name: "Ana",
  status: "booked",
  restaurant_name: "Bistro",
  restaurant_phone: "+40211234567",
};
beforeEach(() => m.lookupReservation.mockReset());

describe("GET calendar.ics", () => {
  it("serves text/calendar with the private-link headers and no token, name or contact in the file", async () => {
    m.lookupReservation.mockResolvedValue(booking);
    const res = await GET(new Request("http://x"), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/calendar");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    const body = await res.text();
    expect(body).toContain("DTSTART:20270110T180000Z");
    expect(body).not.toContain(TOKEN);
    expect(body).not.toContain("Ana");
    expect(m.lookupReservation).toHaveBeenCalledWith("bistro", TOKEN);
  });
  it("is a 404 for an erased booking (status ended, no name), with the private-link headers", async () => {
    m.lookupReservation.mockResolvedValue({ ...booking, status: "ended", first_name: null });
    const res = await GET(new Request("http://x"), ctx());
    expect(res.status).toBe(404);
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });
  it("is a 404 for an unknown token (same as another tenant's)", async () => {
    m.lookupReservation.mockResolvedValue(null);
    const res = await GET(new Request("http://x"), ctx());
    expect(res.status).toBe(404);
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });
  it.each(["cancelled", "declined", "no_show", "ended"])(
    "is a 404 for a %s booking",
    async (status) => {
      m.lookupReservation.mockResolvedValue({ ...booking, status });
      expect((await GET(new Request("http://x"), ctx())).status).toBe(404);
    },
  );
});
