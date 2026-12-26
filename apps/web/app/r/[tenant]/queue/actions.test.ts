import { beforeEach, describe, expect, it, vi } from "vitest";
import { QUEUE_ERROR_CODES } from "@repo/shared";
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

import { joinQueue, leaveQueue, subscribePush } from "./actions";

const TOKEN = "0123456789abcdef0123456789abcdef";
const AREA = "55555555-5555-4555-8555-555555555555";
const ts = "2027-01-10T18:00:00+00:00";
const joined = [{ token: TOKEN, status: "waiting", joined_at: ts }];
const input = { name: " Ana ", party: 2, phone: "0721 234 567", area_id: AREA };
const b64 = (n: number) => "A".repeat(n);
// p256dh: 65 bytes -> 87 chars; auth: 16 bytes -> 22 chars
const sub = {
  token: TOKEN,
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  p256dh: `B${b64(86)}`,
  auth: b64(22),
};

beforeEach(() => {
  vi.clearAllMocks();
  rl.take.mockResolvedValue({ ok: true });
  m.rpc.mockResolvedValue({ data: joined, error: null });
});

describe("joinQueue", () => {
  it("returns the token for the redirect and never an id", async () => {
    const res = await joinQueue("bistro", input);
    expect(res).toEqual({ ok: true, data: { token: TOKEN, status: "waiting", joined_at: ts } });
    expect(m.rpc).toHaveBeenCalledWith("queue_join", {
      p_slug: "bistro",
      p_name: "Ana",
      p_party: 2,
      p_phone: "0721 234 567",
      p_area_id: AREA,
    });
  });

  it("sends null for no phone and no area", async () => {
    await joinQueue("bistro", { name: "Ana", party: 1 });
    expect(m.rpc.mock.calls[0]![1]).toMatchObject({ p_phone: null, p_area_id: null });
  });

  it("ignores a tenant_id sent by the client and uses the route slug", async () => {
    await joinQueue("bistro", { ...input, tenant_id: "x", p_slug: "other", slug: "other" });
    expect(JSON.stringify(m.rpc.mock.calls[0])).not.toContain("other");
  });

  it("writes nothing and says nothing specific when the honeypot is filled", async () => {
    const res = await joinQueue("bistro", { ...input, [HONEYPOT_FIELD]: "http://spam" });
    expect(res).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(m.rpc).not.toHaveBeenCalled();
    expect((res as { error: { detail?: string } }).error.detail).toBeUndefined();
  });

  it("accepts an empty honeypot", async () => {
    expect(await joinQueue("bistro", { ...input, [HONEYPOT_FIELD]: "  " })).toMatchObject({
      ok: true,
    });
  });

  it.each([
    ["an empty name", { ...input, name: "  " }, "name"],
    ["a name over 30 characters", { ...input, name: "x".repeat(31) }, "name"],
    ["a control character in the name", { ...input, name: "A\u0000na" }, "name"],
    ["party 0", { ...input, party: 0 }, "party"],
    ["party 100", { ...input, party: 100 }, "party"],
    ["a fractional party", { ...input, party: 2.5 }, "party"],
    ["letters in the phone", { ...input, phone: "call me" }, "phone"],
    ["a bad area id", { ...input, area_id: "nope" }, "area_id"],
  ])("rejects %s before the database, naming the field", async (_n, bad, field) => {
    expect(await joinQueue("bistro", bad)).toMatchObject({
      ok: false,
      error: { code: "invalid_input", detail: field },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("rejects a bad slug and a non-object input", async () => {
    expect(await joinQueue("Not A Slug", input)).toMatchObject({ ok: false });
    expect(await joinQueue("bistro", null)).toMatchObject({ ok: false });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each(Object.keys(QUEUE_ERROR_CODES))("maps database error %s", async (code) => {
    m.rpc.mockResolvedValue({ data: null, error: { message: code, details: "x" } });
    expect(await joinQueue("bistro", input)).toMatchObject({ ok: false, error: { code } });
  });

  it("maps the join refusals with their reasons", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "queue_full", details: "" } });
    expect(await joinQueue("bistro", input)).toMatchObject({
      error: { code: "queue_full", message: "The queue is full, please ask at the door." },
    });
    m.rpc.mockResolvedValue({ data: null, error: { message: "queue_closed", details: "hours" } });
    expect(await joinQueue("bistro", input)).toMatchObject({
      error: { code: "queue_closed", detail: "hours" },
    });
    m.rpc.mockResolvedValue({ data: null, error: { message: "invalid_input", details: "phone" } });
    expect(await joinQueue("bistro", input)).toMatchObject({
      error: { code: "invalid_input", detail: "phone" },
    });
    m.rpc.mockResolvedValue({
      data: null,
      error: { message: "feature_not_in_plan", details: "queue" },
    });
    expect(await joinQueue("bistro", input)).toMatchObject({
      error: { code: "feature_not_in_plan" },
    });
  });

  it("is internal for an unreadable row and never leaks an unexpected error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.rpc.mockResolvedValue({ data: [{ token: "short" }], error: null });
    expect(await joinQueue("bistro", input)).toMatchObject({ error: { code: "internal" } });
    m.rpc.mockResolvedValue({ data: null, error: { message: "connection refused to 10.0.0.1" } });
    const res = await joinQueue("bistro", input);
    expect(JSON.stringify(res)).not.toContain("10.0.0.1");
  });

  it("queues no message (a join sends nothing)", async () => {
    await joinQueue("bistro", input);
    expect(m.after).not.toHaveBeenCalled();
    expect(m.deliver).not.toHaveBeenCalled();
  });

  it("a double submit goes to the database twice (the one-per-phone limit is its job)", async () => {
    await Promise.all([joinQueue("bistro", input), joinQueue("bistro", input)]);
    m.rpc.mockResolvedValue({ data: null, error: { message: "limit_reached", details: "phone" } });
    expect(await joinQueue("bistro", input)).toMatchObject({
      error: { code: "limit_reached", detail: "phone" },
    });
  });
});

describe("leaveQueue", () => {
  it("calls queue_leave with the slug and the token and returns the status", async () => {
    m.rpc.mockResolvedValue({ data: "left", error: null });
    expect(await leaveQueue("bistro", { token: TOKEN })).toEqual({
      ok: true,
      data: { status: "left" },
    });
    expect(m.rpc).toHaveBeenCalledWith("queue_leave", { p_slug: "bistro", p_token: TOKEN });
  });
  it("is idempotent for an expired entry", async () => {
    m.rpc.mockResolvedValue({ data: "expired", error: null });
    expect(await leaveQueue("bistro", { token: TOKEN })).toEqual({
      ok: true,
      data: { status: "expired" },
    });
  });
  it("rejects a malformed token without calling the database", async () => {
    expect(await leaveQueue("bistro", { token: "nope" })).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("answers not_found the same for an unknown token and invalid_transition for a seated one", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "not_found", details: "" } });
    expect(await leaveQueue("bistro", { token: TOKEN })).toMatchObject({
      error: { code: "not_found" },
    });
    m.rpc.mockResolvedValue({
      data: null,
      error: { message: "invalid_transition", details: "seated" },
    });
    expect(await leaveQueue("bistro", { token: TOKEN })).toMatchObject({
      error: { code: "invalid_transition", detail: "seated" },
    });
  });
  it("is internal for an unexpected status", async () => {
    m.rpc.mockResolvedValue({ data: "seated", error: null });
    expect(await leaveQueue("bistro", { token: TOKEN })).toMatchObject({
      error: { code: "internal" },
    });
  });
});

describe("subscribePush", () => {
  it("stores a valid subscription for the token", async () => {
    m.rpc.mockResolvedValue({ data: null, error: null });
    expect(await subscribePush("bistro", sub)).toEqual({ ok: true, data: { subscribed: true } });
    expect(m.rpc).toHaveBeenCalledWith("queue_subscribe_push", {
      p_slug: "bistro",
      p_token: TOKEN,
      p_endpoint: sub.endpoint,
      p_p256dh: sub.p256dh,
      p_auth: sub.auth,
    });
  });

  it.each([
    ["a host off the allowlist", { endpoint: "https://evil.example.com/x" }, "endpoint"],
    ["an http endpoint", { endpoint: "http://fcm.googleapis.com/x" }, "endpoint"],
    ["an internal address", { endpoint: "https://169.254.169.254/x" }, "endpoint"],
    ["a short p256dh", { p256dh: "AAAA" }, "p256dh"],
    ["a short auth", { auth: "AAAA" }, "auth"],
  ])("rejects %s as invalid_subscription (QU009) before the database", async (_n, patch, field) => {
    expect(await subscribePush("bistro", { ...sub, ...patch })).toMatchObject({
      ok: false,
      error: { code: "invalid_subscription", detail: field },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("rejects a malformed token as not_found, the same answer as an unknown one", async () => {
    expect(await subscribePush("bistro", { ...sub, token: "nope" })).toMatchObject({
      error: { code: "not_found" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("maps QU009 from the database and the entry states", async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { message: "invalid_subscription", details: "auth" },
    });
    expect(await subscribePush("bistro", sub)).toMatchObject({
      error: { code: "invalid_subscription", detail: "auth" },
    });
    m.rpc.mockResolvedValue({
      data: null,
      error: { message: "invalid_transition", details: "seated" },
    });
    expect(await subscribePush("bistro", sub)).toMatchObject({
      error: { code: "invalid_transition" },
    });
    m.rpc.mockResolvedValue({ data: null, error: { message: "not_found", details: "" } });
    expect(await subscribePush("bistro", sub)).toMatchObject({ error: { code: "not_found" } });
  });

  it("rejects a bad slug and missing fields", async () => {
    expect(await subscribePush("Bad Slug", sub)).toMatchObject({ ok: false });
    expect(await subscribePush("bistro", { token: TOKEN })).toMatchObject({ ok: false });
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("rate limits (spec 007 AC 10, 11)", () => {
  const limited = { ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 3000 } };
  const refused = {
    ok: false,
    error: {
      code: "RATE_LIMITED",
      message: "Too many attempts. Try again in 50 minutes.",
      retryAfterSeconds: 3000,
    },
  };

  it("a join counts the IP and restaurant (30 per hour), then the IP across restaurants", async () => {
    await joinQueue("bistro", { name: "Ana", party: 2 });
    expect(rl.take).toHaveBeenCalledWith(
      { bucket: "queue-join.ip-tenant", value: "198.51.100.7|bistro" },
      { bucket: "queue-join.ip", value: "198.51.100.7" },
    );
  });

  it("over the limit: RATE_LIMITED before the database call", async () => {
    rl.take.mockResolvedValue(limited);
    expect(await joinQueue("bistro", { name: "Ana", party: 2 })).toEqual(refused);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("a filled honeypot counts as an attempt", async () => {
    await joinQueue("bistro", { name: "Ana", party: 2, [HONEYPOT_FIELD]: "http://spam" });
    expect(rl.take).toHaveBeenCalledTimes(1);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("the limiter being down is `internal` and nothing is written (fail closed)", async () => {
    rl.take.mockResolvedValue({ ok: false, error: "unavailable" });
    expect(await joinQueue("bistro", { name: "Ana", party: 2 })).toMatchObject({
      ok: false,
      error: { code: "internal" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("leave and push subscribe count the IP and are refused over the limit", async () => {
    const token = "0123456789abcdef0123456789abcdef";
    await leaveQueue("bistro", { token });
    expect(rl.take).toHaveBeenLastCalledWith({ bucket: "queue-leave.ip", value: "198.51.100.7" });
    await subscribePush("bistro", { token });
    expect(rl.take).toHaveBeenLastCalledWith({ bucket: "queue-push.ip", value: "198.51.100.7" });
    m.rpc.mockClear();
    rl.take.mockResolvedValue(limited);
    expect(await leaveQueue("bistro", { token })).toEqual(refused);
    expect(await subscribePush("bistro", { token })).toEqual(refused);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("every write goes through guestRpc, after the limiter, with the slug that was counted", async () => {
    await joinQueue("bistro", { name: "Ana", party: 2 });
    await leaveQueue("bistro", { token: TOKEN });
    await subscribePush("bistro", sub);
    expect(m.guest.mock.calls.map((c) => c[0])).toEqual([
      "queue_join",
      "queue_leave",
      "queue_subscribe_push",
    ]);
    expect(m.guest.mock.calls.map((c) => c[1].p_slug)).toEqual(["bistro", "bistro", "bistro"]);
    expect(rl.take.mock.calls[0]![0].value).toBe("198.51.100.7|bistro");
    rl.take.mock.invocationCallOrder.forEach((order, i) =>
      expect(order).toBeLessThan(m.guest.mock.invocationCallOrder[i]!),
    );
  });

  it("over the limit or limiter down: guestRpc is never called", async () => {
    for (const verdict of [limited, { ok: false, error: "unavailable" }]) {
      rl.take.mockResolvedValue(verdict);
      await joinQueue("bistro", { name: "Ana", party: 2 });
      await leaveQueue("bistro", { token: TOKEN });
      await subscribePush("bistro", sub);
    }
    expect(m.guest).not.toHaveBeenCalled();
  });

  it("a bad slug reaches guestRpc in none of the three", async () => {
    await joinQueue("WWW", { name: "Ana", party: 2 });
    await leaveQueue("WWW", { token: TOKEN });
    await subscribePush("WWW", sub);
    expect(m.guest).not.toHaveBeenCalled();
  });
});
