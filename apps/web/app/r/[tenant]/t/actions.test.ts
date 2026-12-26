import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  guest: vi.fn(),
  order: [] as string[],
  jar: new Map<string, string>(),
  set: vi.fn(),
  del: vi.fn(),
}));

const rl = vi.hoisted(() => ({ take: vi.fn() }));
vi.mock("@/lib/rate-limit/take", () => ({
  takeRateLimits: rl.take,
  requestIp: async () => "198.51.100.7",
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (m.jar.has(name) ? { name, value: m.jar.get(name) } : undefined),
    set: (name: string, value: string, options: unknown) => {
      m.jar.set(name, value);
      m.set(name, value, options);
    },
    delete: (arg: { name: string; path: string }) => {
      m.jar.delete(arg.name);
      m.del(arg);
    },
  }),
}));
vi.mock("@/lib/guest/guest-rpc", () => ({
  guestRpc: (fn: string, args: unknown) => {
    m.order.push("rpc");
    m.guest(fn, args);
    return m.rpc(fn, args);
  },
}));

import { cancelGuestRequest, createGuestRequest } from "./actions";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const REQ = "22222222-2222-4222-8222-222222222222";
const SECRET = "ab".repeat(32);
const NAME = (kind: string) =>
  `gr_${kind}_${createHash("sha256").update(TOKEN).digest("hex").slice(0, 16)}`;

const created = (over: Record<string, unknown> = {}) => ({
  data: [
    {
      request_id: REQ,
      kind: "call",
      status: "open",
      extras: [],
      payment: null,
      separate: null,
      secret: SECRET,
      ...over,
    },
  ],
  error: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.order.length = 0;
  m.jar.clear();
  rl.take.mockImplementation(async () => {
    m.order.push("limit");
    return { ok: true };
  });
  m.rpc.mockResolvedValue(created());
});

describe("createGuestRequest", () => {
  it("parses, takes the limits, then calls guestRpc, in that order", async () => {
    await createGuestRequest("bistro", { token: TOKEN, kind: "call" });
    expect(m.order).toEqual(["limit", "rpc"]);
    expect(rl.take).toHaveBeenCalledWith(
      { bucket: "guest-request.ip-tenant", value: "198.51.100.7|bistro" },
      { bucket: "guest-request.ip", value: "198.51.100.7" },
    );
  });

  it("never reaches the limiter or the database with a bad slug, kind or extras", async () => {
    expect(await createGuestRequest("Not A Slug", { token: TOKEN, kind: "call" })).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(await createGuestRequest("bistro", { token: TOKEN, kind: "bill" })).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(
      await createGuestRequest("bistro", { token: TOKEN, kind: "extras", extras: ["wine"] }),
    ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(
      await createGuestRequest("bistro", { token: TOKEN, kind: "call", tenant_id: "x" }),
    ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(rl.take).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("answers a malformed code as an unknown one, before the limiter", async () => {
    for (const token of ["short", `${TOKEN}=`, "x".repeat(300)]) {
      expect(await createGuestRequest("bistro", { token, kind: "call" })).toMatchObject({
        ok: false,
        error: { code: "not_found" },
      });
    }
    expect(rl.take).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("refuses over the limit without calling guestRpc", async () => {
    rl.take.mockResolvedValue({
      ok: false,
      error: { code: "RATE_LIMITED", retryAfterSeconds: 90 },
    });
    const res = await createGuestRequest("bistro", { token: TOKEN, kind: "call" });
    expect(res).toEqual({
      ok: false,
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests from this network. Please ask a member of staff.",
        retryAfterSeconds: 90,
      },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("fails closed when the limiter cannot decide", async () => {
    rl.take.mockResolvedValue({ ok: false, error: "unavailable" });
    expect(await createGuestRequest("bistro", { token: TOKEN, kind: "call" })).toMatchObject({
      ok: false,
      error: { code: "internal" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("sends the route slug and the kind's own arguments", async () => {
    await createGuestRequest("bistro", { token: TOKEN, kind: "call" });
    expect(m.guest).toHaveBeenLastCalledWith("guest_request_create", {
      p_slug: "bistro",
      p_token: TOKEN,
      p_kind: "call",
    });
    await createGuestRequest("bistro", {
      token: TOKEN,
      kind: "bill",
      payment: "cash",
      separate: true,
    });
    expect(m.guest).toHaveBeenLastCalledWith("guest_request_create", {
      p_slug: "bistro",
      p_token: TOKEN,
      p_kind: "bill",
      p_payment: "cash",
      p_separate: true,
    });
    await createGuestRequest("bistro", { token: TOKEN, kind: "extras", extras: ["water"] });
    expect(m.guest).toHaveBeenLastCalledWith("guest_request_create", {
      p_slug: "bistro",
      p_token: TOKEN,
      p_kind: "extras",
      p_extras: ["water"],
    });
  });

  it("puts the secret in an httpOnly Lax Secure Path=/ cookie for 2 hours, and never in the answer", async () => {
    const res = await createGuestRequest("bistro", { token: TOKEN, kind: "call" });
    expect(res).toEqual({
      ok: true,
      data: { request_id: REQ, kind: "call", status: "open", mine: true },
    });
    expect(JSON.stringify(res)).not.toContain(SECRET);
    expect(m.set).toHaveBeenCalledWith(NAME("call"), `${REQ}.${SECRET}`, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7200,
    });
  });

  it("names the cookie by kind and the hash of the code, not the code", async () => {
    await createGuestRequest("bistro", { token: TOKEN, kind: "call" });
    const name = m.set.mock.calls[0]![0] as string;
    expect(name).toMatch(/^gr_call_[0-9a-f]{16}$/);
    expect(name).not.toContain(TOKEN);
  });

  it("sets no cookie for a merge into someone else's request, and the answer is not 'mine'", async () => {
    m.rpc.mockResolvedValue(created({ secret: null }));
    const res = await createGuestRequest("bistro", { token: TOKEN, kind: "call" });
    expect(res).toMatchObject({ ok: true, data: { mine: false } });
    expect(m.set).not.toHaveBeenCalled();
  });

  it("keeps the cookie of this device's own request when it asks again", async () => {
    m.jar.set(NAME("call"), `${REQ}.${SECRET}`);
    m.rpc.mockResolvedValue(created({ secret: null }));
    expect(await createGuestRequest("bistro", { token: TOKEN, kind: "call" })).toMatchObject({
      ok: true,
      data: { mine: true },
    });
    expect(m.set).not.toHaveBeenCalled();
  });

  it.each([
    ["not_found", "not_found"],
    ["closed", "closed"],
    ["no_open_order", "no_open_order"],
    ["limit_reached", "limit_reached"],
    ["tenant_deactivated", "tenant_deactivated"],
    ["feature_not_in_plan", "feature_not_in_plan"],
    ["invalid_input", "invalid_input"],
    ["something else", "internal"],
  ])("maps the database error %s to %s", async (message, code) => {
    m.rpc.mockResolvedValue({ data: null, error: { message, code: "XX000" } });
    expect(await createGuestRequest("bistro", { token: TOKEN, kind: "call" })).toMatchObject({
      ok: false,
      error: { code },
    });
  });

  it("says what to do at a table with no open bill", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "no_open_order" } });
    const res = await createGuestRequest("bistro", {
      token: TOKEN,
      kind: "bill",
      payment: "card",
      separate: false,
    });
    expect(res).toMatchObject({
      error: { message: "There's no open bill for this table yet. Call the waiter instead." },
    });
  });

  it("answers an unexpected row as internal", async () => {
    m.rpc.mockResolvedValue({ data: [{ request_id: "nope" }], error: null });
    expect(await createGuestRequest("bistro", { token: TOKEN, kind: "call" })).toMatchObject({
      ok: false,
      error: { code: "internal" },
    });
    expect(m.set).not.toHaveBeenCalled();
  });
});

describe("cancelGuestRequest", () => {
  beforeEach(() => {
    m.jar.set(NAME("call"), `${REQ}.${SECRET}`);
    m.rpc.mockResolvedValue({ data: [{ request_id: REQ, status: "cancelled" }], error: null });
  });

  it("parses, takes its own limit, then calls with the id and secret from the cookie", async () => {
    const res = await cancelGuestRequest("bistro", { token: TOKEN, kind: "call" });
    expect(res).toEqual({ ok: true, data: { status: "cancelled" } });
    expect(m.order).toEqual(["limit", "rpc"]);
    expect(rl.take).toHaveBeenCalledWith({
      bucket: "guest-request-cancel.ip",
      value: "198.51.100.7",
    });
    expect(m.guest).toHaveBeenCalledWith("guest_request_cancel", {
      p_slug: "bistro",
      p_token: TOKEN,
      p_request_id: REQ,
      p_secret: SECRET,
    });
  });

  it("deletes the cookie (same path) once cancelled", async () => {
    await cancelGuestRequest("bistro", { token: TOKEN, kind: "call" });
    expect(m.del).toHaveBeenCalledWith({ name: NAME("call"), path: "/" });
  });

  it("takes no secret or request id from the browser", async () => {
    expect(
      await cancelGuestRequest("bistro", { token: TOKEN, kind: "call", secret: SECRET }),
    ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("has nothing to cancel without this device's cookie, and never calls the database", async () => {
    m.jar.clear();
    expect(await cancelGuestRequest("bistro", { token: TOKEN, kind: "call" })).toMatchObject({
      ok: false,
      error: { code: "not_cancellable" },
    });
    m.jar.set(NAME("call"), "garbage");
    expect(await cancelGuestRequest("bistro", { token: TOKEN, kind: "call" })).toMatchObject({
      ok: false,
      error: { code: "not_cancellable" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("does not use the cookie of another kind or another code", async () => {
    expect(await cancelGuestRequest("bistro", { token: TOKEN, kind: "bill" })).toMatchObject({
      error: { code: "not_cancellable" },
    });
    expect(
      await cancelGuestRequest("bistro", { token: "ZyXwVuTsRqPoNmLkJiHgFe", kind: "call" }),
    ).toMatchObject({ error: { code: "not_cancellable" } });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("a taken request (GR005) is not cancellable and the dead cookie goes", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "not_cancellable" } });
    expect(await cancelGuestRequest("bistro", { token: TOKEN, kind: "call" })).toMatchObject({
      ok: false,
      error: { code: "not_cancellable" },
    });
    expect(m.del).toHaveBeenCalledWith({ name: NAME("call"), path: "/" });
  });

  it("refuses over the limit before reading the cookie or calling", async () => {
    rl.take.mockResolvedValue({ ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 5 } });
    expect(await cancelGuestRequest("bistro", { token: TOKEN, kind: "call" })).toMatchObject({
      ok: false,
      error: { code: "RATE_LIMITED" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });
});
