import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MAX_ONLINE_BOOKINGS_PER_HOUR,
  MAX_OPEN_ONLINE_REQUESTS,
  NOTIFICATION_STATUSES,
  NOTIFICATION_TEMPLATES,
  NOTIFY_CHANNELS,
  RESERVATION_AUTO_CONFIRM_MAX_MAX,
  RESERVATION_DURATION_MAX,
  RESERVATION_DURATION_MIN,
  RESERVATION_ERROR_CODES,
  RESERVATION_EVENT_ACTIONS,
  RESERVATION_HORIZON_DAYS_MAX,
  RESERVATION_MAX_PARTY_MAX,
  RESERVATION_MIN_LEAD_MAX,
  RESERVATION_NAME_MAX,
  RESERVATION_NOTE_MAX,
  RESERVATION_PARTY_MAX,
  RESERVATION_REASON_MAX,
  RESERVATION_SETTINGS_DEFAULTS,
  RESERVATION_SOURCES,
  RESERVATION_STATUSES,
  TENANT_COUNTRIES,
  adminCreateTenantInputSchema,
  adminUpdateTenantInputSchema,
  availabilitySlotSchema,
  changeReservationInputSchema,
  guestBookingInputSchema,
  guestCreateResultSchema,
  reservationLookupSchema,
  reservationRealtimePayloadSchema,
  reservationSchema,
  reservationWriteResultSchema,
  staffBookingInputSchema,
  updateReservationSettingsInputSchema,
} from "../index";

const read = (name: string) =>
  readFileSync(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), "utf8");
const schemaSql = read("20270103000000_reservations_schema.sql");
const fnSql = read("20270103000100_reservations_functions.sql");
// spec 007 re-created private.res_raise with RS012 (spec 009 amendment 3 had added RS011) and the event action 'erased'
const erasureSchemaSql = read("20270114000000_guest_erasure_schema.sql");
const erasureFnSql = read("20270114000100_guest_erasure_functions.sql");

/** The quoted values of `<column> ... in (...)` in a check constraint of the schema migration. */
function checkValues(column: string, sql = schemaSql): string[] {
  const m = new RegExp(
    `${column}\\s+(?:text\\s+not\\s+null\\s+(?:default\\s+'[a-z]+'\\s+)?)?check\\s*\\(\\s*${column}\\s+in\\s*\\(([^)]*)\\)`,
  ).exec(sql);
  if (!m) throw new Error(`no check found for ${column}`);
  return [...m[1]!.matchAll(/'([a-z_A-Z]+)'/g)].map((x) => x[1]!);
}

describe("constants match the SQL", () => {
  it("statuses, sources, channels, templates, event actions", () => {
    expect(checkValues("status")).toEqual([...RESERVATION_STATUSES]);
    expect(checkValues("source")).toEqual([...RESERVATION_SOURCES]);
    expect(checkValues("notify_channel")).toEqual([...NOTIFY_CHANNELS]);
    expect(checkValues("channel")).toEqual([...NOTIFY_CHANNELS]);
    expect(checkValues("template")).toEqual([...NOTIFICATION_TEMPLATES]);
  });
  it("event actions (the check of spec 007 replaced the original)", () => {
    const m = /reservation_events_action_check check \(action in \(([^)]*)\)/.exec(
      erasureSchemaSql,
    )!;
    expect([...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1])).toEqual([
      ...RESERVATION_EVENT_ACTIONS,
    ]);
  });
  it("notification statuses", () => {
    const m = /status text not null default 'queued' check \(status in \(([^)]*)\)\)/.exec(
      schemaSql,
    )!;
    expect([...m[1]!.matchAll(/'([a-z]+)'/g)].map((x) => x[1])).toEqual([...NOTIFICATION_STATUSES]);
  });
  it("limits", () => {
    expect(schemaSql).toContain(`length(name) between 1 and ${RESERVATION_NAME_MAX}`);
    expect(schemaSql).toContain(`length(note) between 1 and ${RESERVATION_NOTE_MAX}`);
    expect(schemaSql).toContain(`party between 1 and ${RESERVATION_PARTY_MAX}`);
    expect(schemaSql).toContain(
      `duration between ${RESERVATION_DURATION_MIN} and ${RESERVATION_DURATION_MAX}`,
    );
    expect(schemaSql).toContain(`min_lead between 0 and ${RESERVATION_MIN_LEAD_MAX}`);
    expect(schemaSql).toContain(`horizon_days between 1 and ${RESERVATION_HORIZON_DAYS_MAX}`);
    expect(schemaSql).toContain(`max_party between 1 and ${RESERVATION_MAX_PARTY_MAX}`);
    expect(schemaSql).toContain(
      `auto_confirm_max between 0 and ${RESERVATION_AUTO_CONFIRM_MAX_MAX}`,
    );
    expect(fnSql).toContain(`length(v_reason) not between 1 and ${RESERVATION_REASON_MAX}`);
    expect(fnSql).toContain(`length(v_name) not between 1 and ${RESERVATION_NAME_MAX}`);
  });
  it("settings defaults", () => {
    const d = RESERVATION_SETTINGS_DEFAULTS;
    expect(schemaSql).toContain(`duration int not null default ${d.duration}`);
    expect(schemaSql).toContain(`min_lead int not null default ${d.min_lead}`);
    expect(schemaSql).toContain(`horizon_days int not null default ${d.horizon_days}`);
    expect(schemaSql).toContain(`max_party int not null default ${d.max_party}`);
    expect(schemaSql).toContain(`auto_confirm_max int not null default ${d.auto_confirm_max}`);
    expect(schemaSql).toContain("accepting boolean not null default true");
    // the fallback row of private.res_settings
    expect(fnSql).toContain(`v.duration := ${d.duration};`);
    expect(fnSql).toContain(`v.min_lead := ${d.min_lead};`);
    expect(fnSql).toContain(`v.horizon_days := ${d.horizon_days};`);
    expect(fnSql).toContain(`v.max_party := ${d.max_party};`);
    expect(fnSql).toContain(`v.auto_confirm_max := ${d.auto_confirm_max};`);
  });
  it("error codes and SQLSTATEs of private.res_raise", () => {
    const raise = /create or replace function private\.res_raise[\s\S]*?\$\$;/.exec(
      erasureFnSql,
    )![0];
    const pairs = [...raise.matchAll(/when '([a-z_]+)' then '([0-9A-Z]{5})'/g)].map(
      (m) => [m[1], m[2]] as const,
    );
    expect(Object.fromEntries(pairs)).toEqual(RESERVATION_ERROR_CODES);
  });
  it("the abuse caps", () => {
    expect(fnSql).toContain(`>= ${MAX_ONLINE_BOOKINGS_PER_HOUR} then`);
    expect(fnSql).toContain(`>= ${MAX_OPEN_ONLINE_REQUESTS} then`);
  });
  it("the Realtime policy lists the topic", () => {
    expect(fnSql).toContain(":reservations$'");
  });
  it("countries: the check constraint, the phone rules table and the TypeScript table agree", () => {
    const check = /tenants_country_valid check \(country in \(([^)]*)\)\)/.exec(schemaSql)!;
    const inCheck = [...check[1]!.matchAll(/'([A-Z]{2})'/g)].map((x) => x[1]!);
    expect(inCheck).toEqual([...TENANT_COUNTRIES]);
    const rules = [...schemaSql.matchAll(/\('([A-Z]{2})', '(\d+)', '(\d*)', (\d+), (\d+)\)/g)].map(
      (m) => ({ country: m[1]!, code: m[2]!, trunk: m[3]!, min: Number(m[4]), max: Number(m[5]) }),
    );
    expect(rules.map((r) => r.country)).toEqual([...TENANT_COUNTRIES]);
  });
  it("countries: the TypeScript phone table equals private.country_phone_rules", () => {
    const rules = [...schemaSql.matchAll(/\('([A-Z]{2})', '(\d+)', '(\d*)', (\d+), (\d+)\)/g)].map(
      (m) => ({
        country: m[1]!,
        code: m[2]!,
        trunk: m[3]!,
        min: Number(m[4]),
        max: Number(m[5]),
      }),
    );
    {
      const ts = readFileSync(new URL("../phone.ts", import.meta.url), "utf8");
      const tsRules = [
        ...ts.matchAll(
          /([A-Z]{2}): \{ code: "(\d+)", trunk: "(\d*)", length: \[(\d+), (\d+)\] \}/g,
        ),
      ].map((m) => ({
        country: m[1]!,
        code: m[2]!,
        trunk: m[3]!,
        min: Number(m[4]),
        max: Number(m[5]),
      }));
      expect(tsRules).toEqual(rules);
    }
  });
});

const id = "10000000-0000-0000-0000-000000000001";
const ts = "2027-06-16T16:00:00.123456+00:00";

describe("row and result schemas", () => {
  const row = {
    id,
    tenant_id: id,
    starts_at: ts,
    ends_at: ts,
    party: 4,
    name: "Ana Pop",
    phone: "+40722111222",
    email: null,
    notify_channel: "phone",
    note: null,
    status: "booked",
    table_id: id,
    source: "online",
    created_by: null,
    closed_at: null,
    erased_at: null,
    created_at: ts,
    updated_at: ts,
  };
  it("reservation", () => {
    expect(reservationSchema.safeParse(row).success).toBe(true);
    // an erased booking: initials as the name, no phone (spec 007 AC 1)
    expect(
      reservationSchema.safeParse({
        ...row,
        name: "A. P.",
        phone: null,
        erased_at: ts,
        closed_at: ts,
      }).success,
    ).toBe(true);
    expect(reservationSchema.safeParse({ ...row, status: "completed" }).success).toBe(false);
    expect(reservationSchema.safeParse({ ...row, phone: "0722111222" }).success).toBe(false);
    expect(reservationSchema.safeParse({ ...row, party: 100 }).success).toBe(false);
  });
  it("availability slot, lookup, create result, write result", () => {
    expect(
      availabilitySlotSchema.safeParse({
        starts_at: ts,
        local_time: "19:00",
        available: false,
        reason: "full",
      }).success,
    ).toBe(true);
    expect(
      availabilitySlotSchema.safeParse({
        starts_at: ts,
        local_time: "19:00",
        available: true,
        reason: null,
      }).success,
    ).toBe(true);
    expect(
      availabilitySlotSchema.safeParse({
        starts_at: ts,
        local_time: "19:00",
        available: false,
        reason: "busy",
      }).success,
    ).toBe(false);
    const lookup = {
      starts_at: ts,
      ends_at: ts,
      party: 2,
      first_name: "Ana",
      status: "booked",
      restaurant_name: "Bistro",
      restaurant_phone: null,
    };
    expect(reservationLookupSchema.safeParse(lookup).success).toBe(true);
    expect(Object.keys(reservationLookupSchema.shape).sort()).toEqual(Object.keys(lookup).sort());
    expect(
      guestCreateResultSchema.safeParse({
        token: "0123456789abcdef0123456789abcdef",
        status: "requested",
        starts_at: ts,
        notification_ids: [id],
      }).success,
    ).toBe(true);
    expect(
      guestCreateResultSchema.safeParse({
        token: "short",
        status: "booked",
        starts_at: ts,
        notification_ids: [],
      }).success,
    ).toBe(false);
    expect(
      reservationWriteResultSchema.safeParse({
        id,
        status: "seated",
        table_id: id,
        starts_at: ts,
        notification_ids: [],
      }).success,
    ).toBe(true);
    expect(
      reservationRealtimePayloadSchema.safeParse({
        id,
        action: "arrived",
        status: "seated",
        starts_at: ts,
        table_id: id,
      }).success,
    ).toBe(true);
  });
});

describe("input schemas", () => {
  const guest = {
    starts_at: ts,
    party: 2,
    name: "  Ana Pop ",
    phone: "0722 111 222",
    email: " Ana@Example.com ",
    channel: "email",
    note: null,
  };
  it("guest booking trims and lower-cases", () => {
    const r = guestBookingInputSchema.parse(guest);
    expect(r.name).toBe("Ana Pop");
    expect(r.email).toBe("ana@example.com");
  });
  it("guest booking: the email channel needs an email, the phone channel does not", () => {
    expect(guestBookingInputSchema.safeParse({ ...guest, email: null }).success).toBe(false);
    expect(guestBookingInputSchema.safeParse({ ...guest, email: undefined }).success).toBe(false);
    expect(
      guestBookingInputSchema.safeParse({ ...guest, email: null, channel: "phone" }).success,
    ).toBe(true);
  });
  it("guest booking: limits", () => {
    expect(guestBookingInputSchema.safeParse({ ...guest, name: "x".repeat(61) }).success).toBe(
      false,
    );
    expect(guestBookingInputSchema.safeParse({ ...guest, note: "x".repeat(301) }).success).toBe(
      false,
    );
    expect(guestBookingInputSchema.safeParse({ ...guest, phone: "07a2" }).success).toBe(false);
    expect(guestBookingInputSchema.safeParse({ ...guest, party: 0 }).success).toBe(false);
    expect(guestBookingInputSchema.safeParse({ ...guest, channel: "sms" }).success).toBe(false);
  });
  it("staff booking takes an optional table", () => {
    expect(
      staffBookingInputSchema.safeParse({ ...guest, channel: "phone", email: null, table_id: id })
        .success,
    ).toBe(true);
    expect(staffBookingInputSchema.safeParse({ ...guest, table_id: "nope" }).success).toBe(false);
  });
  it("change needs the time or the party", () => {
    expect(changeReservationInputSchema.safeParse({ id }).success).toBe(false);
    expect(changeReservationInputSchema.safeParse({ id, party: 3 }).success).toBe(true);
    expect(changeReservationInputSchema.safeParse({ id, starts_at: ts }).success).toBe(true);
  });
  it("settings bounds", () => {
    const ok = { ...RESERVATION_SETTINGS_DEFAULTS };
    expect(updateReservationSettingsInputSchema.safeParse(ok).success).toBe(true);
    expect(updateReservationSettingsInputSchema.safeParse({ ...ok, duration: 20 }).success).toBe(
      false,
    );
    expect(
      updateReservationSettingsInputSchema.safeParse({ ...ok, horizon_days: 61 }).success,
    ).toBe(false);
    expect(
      updateReservationSettingsInputSchema.safeParse({ ...ok, auto_confirm_max: -1 }).success,
    ).toBe(false);
  });
  it("admin tenant inputs carry the country", () => {
    const create = {
      name: "Casa",
      slug: "casa-noua",
      timezone: "Europe/Bucharest",
      currency: "RON",
      plan_code: "menu",
    };
    expect(adminCreateTenantInputSchema.parse(create).country).toBe("RO");
    expect(adminCreateTenantInputSchema.safeParse({ ...create, country: "DE" }).success).toBe(true);
    expect(adminCreateTenantInputSchema.safeParse({ ...create, country: "XX" }).success).toBe(
      false,
    );
    const update = { tenant_id: id, name: "Casa", timezone: "Europe/Bucharest" };
    expect(adminUpdateTenantInputSchema.parse(update).country).toBeUndefined();
    expect(adminUpdateTenantInputSchema.safeParse({ ...update, country: "FR" }).success).toBe(true);
  });
});
