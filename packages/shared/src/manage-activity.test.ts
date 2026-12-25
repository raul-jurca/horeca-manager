import { describe, expect, it } from "vitest";
import {
  ACTION_GROUPS,
  ACTIVITY_ACTIONS,
  ACTIVITY_GROUP_ACTIONS,
  MANAGE_ERROR_CODES,
  activityActorsResultSchema,
  activityCursorTokenSchema,
  activityFeedInputSchema,
  activityFeedResultSchema,
  activityFiltersSchema,
  activityTimelineResultSchema,
  encodeActivityCursor,
  toActivityFeedArgs,
} from "./index";

const row = {
  source: "activity",
  id: "0000000000000000042",
  occurred_at: "2027-03-10T21:05:00.123456+00:00",
  actor_kind: "member",
  actor_user_id: "24110000-0000-0000-0000-000000000004",
  actor_name: "Wanda",
  actor_role: "waiter",
  actor_active: true,
  action: "line_voided",
  entity: "order_line",
  order_id: "24b00000-0000-0000-0000-000000000001",
  order_number: 7,
  table_id: "24d00000-0000-0000-0000-000000000001",
  table_label: "T1",
  summary: {
    name: "Beer",
    quantity: 1,
    amount_minor: 1000,
    currency: "RON",
    reason: "Changed mind",
  },
};

describe("activity constants", () => {
  it("maps MG015 and MG016", () => {
    expect(MANAGE_ERROR_CODES.activity_invalid_filter).toBe("MG015");
    expect(MANAGE_ERROR_CODES.activity_order_not_found).toBe("MG016");
    expect(MANAGE_ERROR_CODES.reauth_required).toBe("MG017");
  });

  it("covers every action once in the five activity groups, and the groups in ACTION_GROUPS", () => {
    const grouped = Object.values(ACTIVITY_GROUP_ACTIONS).flat();
    expect([...grouped].sort()).toEqual([...ACTIVITY_ACTIONS].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
    expect(ACTION_GROUPS).toEqual([
      "orders",
      "lines",
      "kitchen",
      "payments",
      "tables",
      "bookings",
      "queue",
    ]);
  });
});

describe("activity cursor", () => {
  const cursor = {
    t: "2027-03-10T21:05:00.123456+00:00",
    s: "reservation",
    id: "24f00000-0000-0000-0000-000000000001",
  } as const;

  it("round-trips through the opaque token", () => {
    const token = encodeActivityCursor(cursor);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(activityCursorTokenSchema.parse(token)).toEqual(cursor);
  });

  it("refuses a token that is not a cursor", () => {
    const b64 = (v: unknown) => btoa(JSON.stringify(v)).replaceAll("=", "");
    expect(activityCursorTokenSchema.safeParse("not base64 !").success).toBe(false);
    expect(activityCursorTokenSchema.safeParse(btoa("not json")).success).toBe(false);
    expect(
      activityCursorTokenSchema.safeParse(b64({ t: cursor.t, s: "bogus", id: "1" })).success,
    ).toBe(false);
    expect(
      activityCursorTokenSchema.safeParse(b64({ t: "yesterday", s: "queue", id: "1" })).success,
    ).toBe(false);
    expect(
      activityCursorTokenSchema.safeParse(b64({ t: cursor.t, s: "queue", id: "1", x: 1 })).success,
    ).toBe(false);
    expect(
      activityCursorTokenSchema.safeParse(b64({ t: cursor.t, s: "queue", id: "" })).success,
    ).toBe(false);
  });
});

describe("activity filters", () => {
  it("accepts the empty filter and a full one", () => {
    expect(activityFiltersSchema.parse({})).toEqual({});
    const full = {
      table_id: "24d00000-0000-0000-0000-000000000001",
      order_number: 12,
      staff_id: "24110000-0000-0000-0000-000000000004",
      groups: ["orders", "payments"],
      from: "2027-03-01T00:00:00+00:00",
      to: "2027-03-08T00:00:00+00:00",
    };
    expect(activityFiltersSchema.parse(full)).toEqual(full);
  });

  it("refuses what the database refuses (MG015)", () => {
    const f = (v: object) => activityFiltersSchema.safeParse(v).success;
    expect(f({ from: "2027-03-08T00:00:00+00:00", to: "2027-03-01T00:00:00+00:00" })).toBe(false);
    expect(f({ from: "2027-03-01T00:00:00+00:00", to: "2027-03-01T00:00:00+00:00" })).toBe(false);
    expect(f({ from: "2026-03-01T00:00:00+00:00", to: "2027-03-01T00:00:00+00:00" })).toBe(true);
    expect(f({ from: "2026-03-01T00:00:00+00:00", to: "2027-03-01T00:00:01+00:00" })).toBe(false);
    expect(f({ groups: [] })).toBe(false);
    expect(f({ groups: ["orders", "orders"] })).toBe(false);
    expect(f({ groups: ["menu"] })).toBe(false);
    expect(f({ order_number: 0 })).toBe(false);
    expect(f({ table_id: "not-a-uuid" })).toBe(false);
    expect(f({ tenant_id: "24000000-0000-0000-0000-000000000001" })).toBe(false);
  });

  it("builds the RPC arguments, leaving unset filters out and never taking a tenant from the input", () => {
    const token = encodeActivityCursor({
      t: "2027-03-10T21:05:00.123456+00:00",
      s: "queue",
      id: "24f10000-0000-0000-0000-000000000001",
    });
    const input = activityFeedInputSchema.parse({
      filters: { order_number: 3, groups: ["bookings"], to: "2027-03-08T00:00:00+00:00" },
      cursor: token,
    });
    expect(toActivityFeedArgs("tenant-1", input)).toEqual({
      p_tenant_id: "tenant-1",
      p_to: "2027-03-08T00:00:00+00:00",
      p_order_number: 3,
      p_groups: ["bookings"],
      p_cursor_at: "2027-03-10T21:05:00.123456+00:00",
      p_cursor_source: "queue",
      p_cursor_id: "24f10000-0000-0000-0000-000000000001",
    });
    expect(toActivityFeedArgs("tenant-1", activityFeedInputSchema.parse({}))).toEqual({
      p_tenant_id: "tenant-1",
    });
  });
});

describe("activity results", () => {
  it("parses a page and its cursor", () => {
    const result = {
      rows: [
        row,
        {
          ...row,
          source: "reservation",
          id: "24f00000-0000-0000-0000-000000000001",
          actor_kind: "guest",
          actor_user_id: null,
          actor_name: null,
          actor_role: null,
          actor_active: null,
          action: "created",
          entity: "reservation",
          order_id: null,
          order_number: null,
          summary: { party: 2 },
        },
      ],
      next: {
        t: "2027-03-10T21:05:00.123456+00:00",
        s: "reservation",
        id: "24f00000-0000-0000-0000-000000000001",
      },
    };
    expect(activityFeedResultSchema.parse(result)).toEqual(result);
    expect(activityFeedResultSchema.parse({ rows: [], next: null }).next).toBeNull();
  });

  it("refuses an unknown key on a row (a leak would show up as one)", () => {
    expect(() =>
      activityFeedResultSchema.parse({ rows: [{ ...row, phone: "+40722000001" }], next: null }),
    ).toThrow();
  });

  it("parses a timeline", () => {
    const timeline = {
      order: {
        id: row.order_id,
        number: 7,
        status: "closed",
        table_id: row.table_id,
        table_label: "T1",
        opened_at: "2027-03-10T20:00:00+00:00",
        closed_at: "2027-03-10T21:30:00+00:00",
      },
      rows: [row],
      truncated: false,
    };
    expect(activityTimelineResultSchema.parse(timeline)).toEqual(timeline);
  });
});

describe("activity actors", () => {
  it("parses the staff filter list, with a former member and no snapshot", () => {
    const result = {
      actors: [
        {
          user_id: "24110000-0000-0000-0000-000000000004",
          name: "Wanda",
          role: "waiter",
          active: true,
        },
        { user_id: "24110000-0000-0000-0000-000000000005", name: null, role: null, active: false },
      ],
    };
    expect(activityActorsResultSchema.parse(result)).toEqual(result);
    expect(activityActorsResultSchema.parse({ actors: [] }).actors).toEqual([]);
  });

  it("refuses an unknown key", () => {
    expect(() =>
      activityActorsResultSchema.parse({
        actors: [
          {
            user_id: "24110000-0000-0000-0000-000000000004",
            name: "W",
            role: "waiter",
            active: true,
            email: "x",
          },
        ],
      }),
    ).toThrow();
  });
});
