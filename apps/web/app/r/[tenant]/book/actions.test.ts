import { beforeEach, describe, expect, it, vi } from "vitest";
import { RESERVATION_ERROR_CODES } from "@repo/shared";
import { HONEYPOT_FIELD } from "@/lib/reservations/honeypot";

const m = vi.hoisted(() => ({ rpc: vi.fn(), guest: vi.fn(), after: vi.fn(), deliver: vi.fn() }));

const rl = vi.hoisted(() => ({ take: vi.fn() }));
vi.mock("@/lib/rate-limit/take", () => ({
  takeRateLimits: rl.take,
  requestIp: async () => "198.51.100.7",
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/notifications/deliver", () => ({ deliver: m.deliver }));
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: () => ({ rpc: m.rpc }) }));
// the guest writes go through guestRpc (service role, #255); `m.guest` records them, `m.rpc` answers them
vi.mock("@/lib/guest/guest-rpc", () => ({
  guestRpc: (fn: string, args: unknown) => {
    m.guest(fn, args);
    return m.rpc(fn, args);
  },
}));

import {
  cancelGuestBooking,
  createGuestBooking,
  getAvailabilityAction,
  getPublicConfigAction,
} from "./actions";

const NOTIF = "44444444-4444-4444-8444-444444444444";
const TOKEN = "0123456789abcdef0123456789abcdef";
const ts = "2027-01-10T18:00:00+00:00";
const config = [
  {
    accepting: true,
    max_party: 8,
    biggest_table: 6,
    horizon_days: 14,
    duration: 120,
    country: "RO",
  },
];
const created = [{ token: TOKEN, status: "booked", starts_at: ts, notification_ids: [NOTIF] }];
const input = {
  starts_at: ts,
  party: 4,
  name: " Ana ",
  phone: "0721 234 567",
  email: "Ana@Example.com",
  channel: "email",
  note: "",
};

function rpcs(map: Record<string, { data: unknown; error: unknown }>) {
  m.rpc.mockImplementation(
    async (fn: string) => map[fn] ?? { data: null, error: { message: "boom" } },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  rl.take.mockResolvedValue({ ok: true });
  process.env.NEXT_PUBLIC_SITE_URL = "https://site.test";
  rpcs({
    reservation_public_config: { data: config, error: null },
    reservation_create_guest: { data: created, error: null },
  });
});

describe("createGuestBooking", () => {
  it("normalises the phone with the tenant country, returns the token, never an id", async () => {
    const res = await createGuestBooking("bistro", input);
    expect(res).toEqual({ ok: true, data: { token: TOKEN, status: "booked", starts_at: ts } });
    expect(JSON.stringify(res)).not.toContain(NOTIF);
    expect(m.rpc).toHaveBeenCalledWith("reservation_create_guest", {
      p_slug: "bistro",
      p_starts_at: ts,
      p_party: 4,
      p_name: "Ana",
      p_phone: "+40721234567",
      p_email: "ana@example.com",
      p_channel: "email",
      p_note: null,
    });
  });

  it("uses the tenant's country for a national number", async () => {
    rpcs({
      reservation_public_config: { data: [{ ...config[0], country: "GB" }], error: null },
      reservation_create_guest: { data: created, error: null },
    });
    await createGuestBooking("bistro", { ...input, phone: "07911 123456" });
    expect(m.rpc.mock.calls.at(-1)![1].p_phone).toBe("+447911123456");
  });

  it("hands deliver the ids and the private link, in memory, after the response", async () => {
    await createGuestBooking("bistro", input);
    expect(m.deliver).not.toHaveBeenCalled();
    await m.after.mock.calls[0]![0]();
    expect(m.deliver).toHaveBeenCalledWith([NOTIF], {
      links: { [NOTIF]: `https://site.test/r/bistro/book/${TOKEN}` },
    });
  });

  it("rejects a filled honeypot without touching the database", async () => {
    const res = await createGuestBooking("bistro", {
      ...input,
      [HONEYPOT_FIELD]: "http://spam.test",
    });
    expect(res).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
  });

  it("accepts an empty or whitespace honeypot", async () => {
    expect(await createGuestBooking("bistro", { ...input, [HONEYPOT_FIELD]: "  " })).toMatchObject({
      ok: true,
    });
  });

  it.each([
    ["no name", { name: "  " }],
    ["a bad phone", { phone: "call me" }],
    ["a 0 party", { party: 0 }],
    ["email channel without email", { email: null }],
    ["a long note", { note: "x".repeat(301) }],
    ["a bad time", { starts_at: "tomorrow" }],
  ])("rejects %s", async (_n, over) => {
    expect(await createGuestBooking("bistro", { ...input, ...over })).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("rejects a phone that is invalid for the country, with the field", async () => {
    expect(await createGuestBooking("bistro", { ...input, phone: "12" })).toMatchObject({
      ok: false,
      error: { code: "invalid_input", detail: "phone" },
    });
  });

  it("ignores a tenant id sent by the client", async () => {
    await createGuestBooking("bistro", {
      ...input,
      tenant_id: "9".repeat(8) + "-9999-4999-8999-999999999999",
      slug: "other",
    });
    expect(JSON.stringify(m.rpc.mock.calls)).not.toContain("other");
    expect(JSON.stringify(m.rpc.mock.calls)).not.toContain("tenant_id");
  });

  it.each(Object.keys(RESERVATION_ERROR_CODES))("maps database error %s", async (code) => {
    rpcs({
      reservation_public_config: { data: config, error: null },
      reservation_create_guest: { data: null, error: { message: code, details: "" } },
    });
    expect(await createGuestBooking("bistro", input)).toMatchObject({ ok: false, error: { code } });
    expect(m.after).not.toHaveBeenCalled();
  });

  it("maps a raw 23P01 to slot_taken", async () => {
    rpcs({
      reservation_public_config: { data: config, error: null },
      reservation_create_guest: { data: null, error: { code: "23P01", message: "exclusion" } },
    });
    expect(await createGuestBooking("bistro", input)).toMatchObject({
      ok: false,
      error: { code: "slot_taken" },
    });
  });

  it("returns the plan error from the config call without creating", async () => {
    rpcs({
      reservation_public_config: {
        data: null,
        error: { message: "feature_not_in_plan", details: "reservations" },
      },
    });
    expect(await createGuestBooking("bistro", input)).toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan" },
    });
    expect(m.rpc).toHaveBeenCalledTimes(1);
  });

  it("books without a link when the site url is unusable, and still delivers", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "not a url";
    await createGuestBooking("bistro", input);
    await m.after.mock.calls[0]![0]();
    expect(m.deliver).toHaveBeenCalledWith([NOTIF], { links: {} });
  });

  it("returns requested for a large party", async () => {
    rpcs({
      reservation_public_config: { data: config, error: null },
      reservation_create_guest: { data: [{ ...created[0], status: "requested" }], error: null },
    });
    expect(await createGuestBooking("bistro", { ...input, party: 8 })).toMatchObject({
      data: { status: "requested" },
    });
  });
});

describe("cancelGuestBooking", () => {
  it("cancels by token for the route tenant", async () => {
    rpcs({ reservation_cancel_guest: { data: "cancelled", error: null } });
    expect(await cancelGuestBooking("bistro", { token: TOKEN })).toEqual({
      ok: true,
      data: { status: "cancelled" },
    });
    expect(m.rpc).toHaveBeenCalledWith("reservation_cancel_guest", {
      p_slug: "bistro",
      p_token: TOKEN,
    });
  });
  it("rejects a malformed token before the database", async () => {
    expect(await cancelGuestBooking("bistro", { token: "../etc" })).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it.each(["not_found", "already_started", "invalid_transition"])("maps %s", async (code) => {
    rpcs({ reservation_cancel_guest: { data: null, error: { message: code, details: "" } } });
    expect(await cancelGuestBooking("bistro", { token: TOKEN })).toMatchObject({
      ok: false,
      error: { code },
    });
  });
});

describe("public reads", () => {
  it("returns the config", async () => {
    expect(await getPublicConfigAction("bistro")).toMatchObject({
      ok: true,
      data: { country: "RO", max_party: 8 },
    });
  });
  it("returns availability and validates the query", async () => {
    rpcs({
      reservation_availability: {
        data: [{ starts_at: ts, local_time: "20:00", available: false, reason: "full" }],
        error: null,
      },
    });
    expect(await getAvailabilityAction("bistro", { day: "2027-01-10", party: 2 })).toMatchObject({
      ok: true,
      data: [{ local_time: "20:00", reason: "full" }],
    });
    expect(await getAvailabilityAction("bistro", { day: "10/01", party: 2 })).toMatchObject({
      ok: false,
    });
  });
});

describe("rate limits (spec 007 AC 10, 11)", () => {
  const limited = { ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 61 } };
  const refused = {
    ok: false,
    error: {
      code: "RATE_LIMITED",
      message: "Too many attempts. Try again in 2 minutes.",
      retryAfterSeconds: 61,
    },
  };

  it("a booking counts the IP and restaurant, then the IP across restaurants", async () => {
    await createGuestBooking("bistro", input);
    expect(rl.take).toHaveBeenCalledWith(
      { bucket: "booking.ip-tenant", value: "198.51.100.7|bistro" },
      { bucket: "booking.ip", value: "198.51.100.7" },
    );
  });

  it("over the limit: RATE_LIMITED before any database call", async () => {
    rl.take.mockResolvedValue(limited);
    expect(await createGuestBooking("bistro", input)).toEqual(refused);
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
  });

  it("a filled honeypot counts as an attempt", async () => {
    await createGuestBooking("bistro", { ...input, [HONEYPOT_FIELD]: "http://spam" });
    expect(rl.take).toHaveBeenCalledTimes(1);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("the limiter being down is `internal` and nothing is written (fail closed)", async () => {
    rl.take.mockResolvedValue({ ok: false, error: "unavailable" });
    expect(await createGuestBooking("bistro", input)).toMatchObject({
      ok: false,
      error: { code: "internal" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("a bad slug is refused before it is counted", async () => {
    await createGuestBooking("WWW", input);
    expect(rl.take).not.toHaveBeenCalled();
  });

  it("a guest cancel counts the IP and is refused over the limit", async () => {
    await cancelGuestBooking("bistro", { token: TOKEN });
    expect(rl.take).toHaveBeenCalledWith({ bucket: "guest-cancel.ip", value: "198.51.100.7" });
    m.rpc.mockClear();
    rl.take.mockResolvedValue(limited);
    expect(await cancelGuestBooking("bistro", { token: TOKEN })).toEqual(refused);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("the write goes through guestRpc, after the limiter, with the slug that was counted", async () => {
    await createGuestBooking("bistro", input);
    expect(m.guest).toHaveBeenCalledTimes(1);
    expect(m.guest.mock.calls[0]![0]).toBe("reservation_create_guest");
    expect(m.guest.mock.calls[0]![1].p_slug).toBe("bistro");
    expect(rl.take.mock.calls[0]![0].value).toBe("198.51.100.7|bistro");
    expect(rl.take.mock.invocationCallOrder[0]).toBeLessThan(m.guest.mock.invocationCallOrder[0]!);
  });

  it("over the limit: guestRpc is never called, for create and for cancel", async () => {
    rl.take.mockResolvedValue(limited);
    await createGuestBooking("bistro", input);
    await cancelGuestBooking("bistro", { token: TOKEN });
    expect(m.guest).not.toHaveBeenCalled();
  });

  it("the limiter being down: guestRpc is never called (fail closed)", async () => {
    rl.take.mockResolvedValue({ ok: false, error: "unavailable" });
    await createGuestBooking("bistro", input);
    await cancelGuestBooking("bistro", { token: TOKEN });
    expect(m.guest).not.toHaveBeenCalled();
  });

  it("a cancel goes through guestRpc, after the limiter", async () => {
    await cancelGuestBooking("bistro", { token: TOKEN });
    expect(m.guest).toHaveBeenCalledWith("reservation_cancel_guest", {
      p_slug: "bistro",
      p_token: TOKEN,
    });
    expect(rl.take.mock.invocationCallOrder[0]).toBeLessThan(m.guest.mock.invocationCallOrder[0]!);
  });

  it("a bad slug reaches neither the limiter nor guestRpc", async () => {
    await createGuestBooking("WWW", input);
    await cancelGuestBooking("WWW", { token: TOKEN });
    expect(m.guest).not.toHaveBeenCalled();
  });
});
