import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RESERVATION_ERROR_CODES } from "@repo/shared";

const m = vi.hoisted(() => ({
  requireMember: vi.fn(),
  rpc: vi.fn(),
  maybeSingle: vi.fn(),
  after: vi.fn(),
  deliver: vi.fn(),
  getStaffDay: vi.fn(),
  getReservedBadges: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: m.requireMember }));
vi.mock("@/lib/notifications/deliver", () => ({ deliver: m.deliver }));
vi.mock("@/lib/reservations/staff-loaders", () => ({
  getStaffDay: m.getStaffDay,
  getReservedBadges: m.getReservedBadges,
  getStaffAvailability: vi.fn(),
  getFreeTables: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.maybeSingle = m.maybeSingle;
    return { rpc: m.rpc, from: () => chain };
  },
}));

import {
  getReservedBadgesAction,
  assignReservationTable,
  cancelReservation,
  changeReservation,
  confirmReservation,
  createStaffBooking,
  declineReservation,
  eraseReservationGuest,
  markArrived,
  markNoShow,
  updateReservationSettings,
} from "./actions";

const TENANT = "11111111-1111-4111-8111-111111111111";
const OTHER_TENANT = "99999999-9999-4999-8999-999999999999";
const RES = "22222222-2222-4222-8222-222222222222";
const TABLE = "33333333-3333-4333-8333-333333333333";
const NOTIF = "44444444-4444-4444-8444-444444444444";
const ts = "2027-01-10T18:00:00+00:00";
const STAFF = ["owner", "manager", "host", "waiter"];

const writeRow = (over: Record<string, unknown> = {}) => ({
  id: RES,
  status: "booked",
  table_id: TABLE,
  starts_at: ts,
  notification_ids: [NOTIF],
  ...over,
});
const settingsRow = {
  tenant_id: TENANT,
  duration: 120,
  min_lead: 60,
  horizon_days: 14,
  max_party: 8,
  auto_confirm_max: 6,
  accepting: true,
  created_at: ts,
  updated_at: ts,
};

type Case = {
  name: string;
  run: (slug: string, input: unknown) => Promise<{ ok: boolean }>;
  fn: string;
  input: Record<string, unknown>;
  bad: Record<string, unknown>;
  args: Record<string, unknown>;
};
const cases: Case[] = [
  {
    name: "createStaffBooking",
    run: createStaffBooking,
    fn: "reservation_create",
    input: {
      starts_at: ts,
      party: 4,
      name: "Ana",
      phone: "0721 234 567",
      email: null,
      channel: "phone",
    },
    bad: { starts_at: ts, party: 0, name: "Ana", phone: "0721234567", channel: "phone" },
    args: {
      p_starts_at: ts,
      p_party: 4,
      p_name: "Ana",
      p_phone: "0721 234 567",
      p_email: null,
      p_channel: "phone",
      p_note: null,
    },
  },
  {
    name: "confirmReservation",
    run: confirmReservation,
    fn: "reservation_confirm",
    input: { id: RES, table_id: TABLE },
    bad: { id: "nope" },
    args: { p_id: RES, p_table_id: TABLE },
  },
  {
    name: "declineReservation",
    run: declineReservation,
    fn: "reservation_decline",
    input: { id: RES, reason: "Full" },
    bad: { id: RES, reason: "  " },
    args: { p_id: RES, p_reason: "Full" },
  },
  {
    name: "assignReservationTable",
    run: assignReservationTable,
    fn: "reservation_assign_table",
    input: { id: RES, table_id: TABLE },
    bad: { id: RES },
    args: { p_id: RES, p_table_id: TABLE },
  },
  {
    name: "changeReservation",
    run: changeReservation,
    fn: "reservation_change",
    input: { id: RES, starts_at: ts, party: 5 },
    bad: { id: RES },
    args: { p_id: RES, p_starts_at: ts, p_party: 5 },
  },
  {
    name: "markArrived",
    run: markArrived,
    fn: "reservation_arrived",
    input: { id: RES },
    bad: { id: 4 },
    args: { p_id: RES },
  },
  {
    name: "markNoShow",
    run: markNoShow,
    fn: "reservation_no_show",
    input: { id: RES },
    bad: {},
    args: { p_id: RES },
  },
  {
    name: "cancelReservation",
    run: cancelReservation,
    fn: "reservation_cancel",
    input: { id: RES, reason: "Guest called" },
    bad: { id: RES },
    args: { p_id: RES, p_reason: "Guest called" },
  },
];

function member(over: Record<string, unknown> = {}, isDemo = false) {
  m.requireMember.mockResolvedValue({
    tenant: { id: TENANT, slug: "bistro", is_demo: isDemo, timezone: "Europe/Bucharest" },
    user: { id: "u", email: null },
    role: "waiter",
    planCode: "full",
    features: ["pos", "reservations"],
    ...over,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  member();
  m.maybeSingle.mockResolvedValue({
    data: { phone: "+40721234567", notify_channel: "email" },
    error: null,
  });
});

describe.each(cases)("$name", (c) => {
  it("calls the function with the route tenant and returns ids without notification ids", async () => {
    m.rpc.mockResolvedValue({ data: writeRow(), error: null });
    const res = await c.run("bistro", c.input);
    expect(res).toMatchObject({ ok: true, data: { id: RES, status: "booked", table_id: TABLE } });
    expect(JSON.stringify(res)).not.toContain(NOTIF);
    expect(m.requireMember).toHaveBeenCalledWith("bistro", STAFF, {});
    expect(m.rpc).toHaveBeenCalledWith(c.fn, { p_tenant_id: TENANT, ...c.args });
  });

  it("ignores a tenant_id sent by the client", async () => {
    m.rpc.mockResolvedValue({ data: writeRow(), error: null });
    await c.run("bistro", { ...c.input, tenant_id: OTHER_TENANT, p_tenant_id: OTHER_TENANT });
    expect(JSON.stringify(m.rpc.mock.calls[0])).not.toContain(OTHER_TENANT);
  });

  it("rejects invalid input before the session check or the database", async () => {
    await expect(c.run("bistro", c.bad)).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    await expect(c.run("Not A Slug", c.input)).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(m.requireMember).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("does not call the database when requireMember refuses (kitchen, outsider, signed out)", async () => {
    m.requireMember.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;403"));
    await expect(c.run("bistro", c.input)).rejects.toThrow("403");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("answers feature_not_in_plan as a value when the plan lacks reservations", async () => {
    member({ features: ["pos"] });
    const res = await c.run("bistro", c.input);
    expect(res).toMatchObject({
      ok: false,
      error: { code: "feature_not_in_plan", detail: "reservations" },
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each(Object.keys(RESERVATION_ERROR_CODES))("maps database error %s", async (code) => {
    m.rpc.mockResolvedValue({ data: null, error: { message: code, details: "x" } });
    expect(await c.run("bistro", c.input)).toMatchObject({ ok: false, error: { code } });
  });

  it("maps a raw 23P01 to slot_taken", async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { code: "23P01", message: "conflicting key value violates exclusion constraint" },
    });
    const res = await c.run("bistro", c.input);
    expect(res).toMatchObject({ ok: false, error: { code: "slot_taken" } });
    expect(JSON.stringify(res)).not.toContain("exclusion");
  });

  it("maps the plan error PL001 with the plan name", async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { message: "feature_not_in_plan", details: "reservations" },
    });
    const res = (await c.run("bistro", c.input)) as unknown as { error: { message: string } };
    expect(res.error.message).toContain("Full");
  });

  it("turns an unexpected error into internal without leaking its text", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "connection refused to 10.0.0.1" } });
    const res = await c.run("bistro", c.input);
    expect(JSON.stringify(res)).not.toContain("10.0.0.1");
    expect(res).toMatchObject({ error: { code: "internal" } });
  });
});

describe("delivery and the unsent-message decision", () => {
  it("queues deliver with the ids through after(), and says the message is held (no email provider)", async () => {
    m.rpc.mockResolvedValue({ data: writeRow(), error: null });
    const res = await cancelReservation("bistro", { id: RES, reason: "x" });
    expect(res).toMatchObject({ ok: true, data: { messageNotSent: { phone: "+40721234567" } } });
    expect(m.after).toHaveBeenCalledTimes(1);
    expect(m.deliver).not.toHaveBeenCalled(); // runs after the response
    await m.after.mock.calls[0]![0]();
    expect(m.deliver).toHaveBeenCalledWith([NOTIF]);
  });

  it("says held for the demo tenant and for the phone channel", async () => {
    m.rpc.mockResolvedValue({ data: writeRow(), error: null });
    member({}, true);
    expect(await declineReservation("bistro", { id: RES, reason: "x" })).toMatchObject({
      data: { messageNotSent: { phone: "+40721234567" } },
    });
    member({}, false);
    m.maybeSingle.mockResolvedValue({
      data: { phone: "+40721234567", notify_channel: "phone" },
      error: null,
    });
    expect(await declineReservation("bistro", { id: RES, reason: "x" })).toMatchObject({
      data: { messageNotSent: { phone: "+40721234567" } },
    });
  });

  it("neither delivers nor warns when no message was queued", async () => {
    m.rpc.mockResolvedValue({ data: writeRow({ notification_ids: [] }), error: null });
    const res = await markArrived("bistro", { id: RES });
    expect(res).toMatchObject({ ok: true, data: { table_id: TABLE, messageNotSent: null } });
    expect(m.after).not.toHaveBeenCalled();
  });

  it("does not deliver when the write failed", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "slot_taken", details: "" } });
    await changeReservation("bistro", { id: RES, party: 3 });
    expect(m.after).not.toHaveBeenCalled();
  });
});

describe("a configured email provider releases the message (spec 007 AC 18)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("does not warn for an email booking of a real tenant, and still warns for the demo", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_key");
    vi.stubEnv("EMAIL_FROM", "Platform <hi@example.com>");
    m.rpc.mockResolvedValue({ data: writeRow(), error: null });
    expect(await cancelReservation("bistro", { id: RES, reason: "x" })).toMatchObject({
      ok: true,
      data: { messageNotSent: null },
    });
    member({}, true);
    expect(await cancelReservation("bistro", { id: RES, reason: "x" })).toMatchObject({
      data: { messageNotSent: { phone: "+40721234567" } },
    });
  });
});

describe("eraseReservationGuest (spec 007 AC 6)", () => {
  it("calls reservation_erase_guest with the route tenant, for owner and manager only", async () => {
    m.rpc.mockResolvedValue({ data: writeRow({ notification_ids: [] }), error: null });
    const res = await eraseReservationGuest("bistro", {
      id: RES,
      tenant_id: OTHER_TENANT,
    });
    expect(res).toMatchObject({ ok: true, data: { id: RES, messageNotSent: null } });
    expect(m.requireMember).toHaveBeenCalledWith("bistro", ["owner", "manager"], {});
    expect(m.rpc).toHaveBeenCalledWith("reservation_erase_guest", {
      p_tenant_id: TENANT,
      p_reservation_id: RES,
    });
    expect(JSON.stringify(m.rpc.mock.calls[0])).not.toContain(OTHER_TENANT);
    expect(m.after).not.toHaveBeenCalled(); // no guest message
  });

  it("rejects invalid input before the session check", async () => {
    expect(await eraseReservationGuest("bistro", { id: "nope" })).toMatchObject({
      ok: false,
      error: { code: "invalid_input" },
    });
    expect(m.requireMember).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("does not call the database when requireMember refuses a waiter or host", async () => {
    m.requireMember.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;403"));
    await expect(eraseReservationGuest("bistro", { id: RES })).rejects.toThrow("403");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("maps RS012 to 'Cancel the booking first.'", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "booking_not_ended", details: "" } });
    expect(await eraseReservationGuest("bistro", { id: RES })).toMatchObject({
      ok: false,
      error: { code: "booking_not_ended", message: "Cancel the booking first." },
    });
  });

  it("maps a database refusal of the role (42501) without leaking text", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "forbidden", details: "" } });
    expect(await eraseReservationGuest("bistro", { id: RES })).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
  });
});

describe("markArrived", () => {
  it("returns the table id so the UI can navigate", async () => {
    m.rpc.mockResolvedValue({
      data: writeRow({ status: "seated", notification_ids: [] }),
      error: null,
    });
    expect(await markArrived("bistro", { id: RES })).toMatchObject({
      ok: true,
      data: { status: "seated", table_id: TABLE },
    });
  });
  it("maps table_occupied with the table label", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "table_occupied", details: "12" } });
    expect(await markArrived("bistro", { id: RES })).toMatchObject({
      ok: false,
      error: { code: "table_occupied", message: "Table 12 is still occupied", detail: "12" },
    });
  });
});

describe("createStaffBooking", () => {
  it("passes an optional table", async () => {
    m.rpc.mockResolvedValue({ data: writeRow(), error: null });
    await createStaffBooking("bistro", {
      starts_at: ts,
      party: 2,
      name: "Ana",
      phone: "+40721234567",
      email: "a@b.co",
      channel: "email",
      note: "window",
      table_id: TABLE,
    });
    expect(m.rpc.mock.calls[0]![1]).toMatchObject({
      p_table_id: TABLE,
      p_note: "window",
      p_email: "a@b.co",
    });
  });
  it("requires an email on the email channel", async () => {
    expect(
      await createStaffBooking("bistro", {
        starts_at: ts,
        party: 2,
        name: "Ana",
        phone: "+40721234567",
        channel: "email",
      }),
    ).toMatchObject({ ok: false, error: { code: "invalid_input" } });
  });
});

describe("updateReservationSettings", () => {
  const input = {
    duration: 90,
    min_lead: 30,
    horizon_days: 30,
    max_party: 10,
    auto_confirm_max: 4,
    accepting: false,
  };
  it("is for owner and manager only", async () => {
    m.rpc.mockResolvedValue({ data: { ...settingsRow, duration: 90 }, error: null });
    const res = await updateReservationSettings("bistro", input);
    expect(res).toMatchObject({ ok: true, data: { duration: 90 } });
    expect(m.requireMember).toHaveBeenCalledWith("bistro", ["owner", "manager"], {});
    expect(m.rpc).toHaveBeenCalledWith("reservation_update_settings", {
      p_tenant_id: TENANT,
      p_duration: 90,
      p_min_lead: 30,
      p_horizon_days: 30,
      p_max_party: 10,
      p_auto_confirm_max: 4,
      p_accepting: false,
    });
    expect(m.after).not.toHaveBeenCalled();
  });
  it("rejects values outside the bounds", async () => {
    for (const bad of [
      { duration: 10 },
      { horizon_days: 61 },
      { max_party: 0 },
      { accepting: "no" },
    ]) {
      expect(await updateReservationSettings("bistro", { ...input, ...bad })).toMatchObject({
        ok: false,
        error: { code: "invalid_input" },
      });
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("refuses a host through requireMember", async () => {
    m.requireMember.mockRejectedValue(new Error("403"));
    await expect(updateReservationSettings("bistro", input)).rejects.toThrow();
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

describe("getReservedBadgesAction", () => {
  it("returns the loader's badges, and its empty list without the feature or role", async () => {
    m.getReservedBadges.mockResolvedValueOnce([
      { tableId: "t1", startsAt: "2026-12-25T18:30:00Z" },
    ]);
    expect(await getReservedBadgesAction("bistro")).toEqual([
      { tableId: "t1", startsAt: "2026-12-25T18:30:00Z" },
    ]);
    m.getReservedBadges.mockResolvedValueOnce([]);
    expect(await getReservedBadgesAction("bistro")).toEqual([]);
    expect(m.getReservedBadges).toHaveBeenCalledWith("bistro");
  });
});
