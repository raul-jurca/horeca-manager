import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ADMIN_ERROR_CODES,
  INVITE_ERROR_CODES,
  INVITE_MAX_SENDS_PER_HOUR,
  INVITE_VALID_DAYS,
  INVITE_STATES,
  ISO_4217_CODES,
  OWNER_STATES,
  RESERVED_TENANT_SLUGS,
  isReservedTenantSlug,
} from "./constants";
import {
  adminAuditRowSchema,
  adminCreateTenantInputSchema,
  adminDeleteTenantInputSchema,
  adminInviteIdInputSchema,
  adminInviteOwnerInputSchema,
  adminInviteRowSchema,
  adminDeactivationImpactSchema,
  adminListTenantsInputSchema,
  adminMarkTenantPaidInputSchema,
  adminSetTenantActiveInputSchema,
  adminSetTenantBillingInputSchema,
  adminTenantBillingDetailSchema,
  adminTenantBillingResultSchema,
  adminUsageHistoryInputSchema,
  adminUsageHistoryRowSchema,
  adminUsageInputSchema,
  adminUsageRowSchema,
  adminPlanUsageRowSchema,
  adminSendInviteResultSchema,
  adminSetTenantPlanInputSchema,
  adminTenantResultSchema,
  adminTenantRowSchema,
  adminUpdateTenantInputSchema,
  overLimits,
  tenantInviteSchema,
  isoCurrencyCodeSchema,
  setTenantCurrencyInputSchema,
  setTenantCurrencyResultSchema,
} from "./schemas";

const sql = readFileSync(
  new URL("../../../supabase/migrations/20261229000000_platform_admin.sql", import.meta.url),
  "utf8",
);
const sql2 = readFileSync(
  new URL("../../../supabase/migrations/20261230000000_admin_onboarding.sql", import.meta.url),
  "utf8",
);
const sql3 = readFileSync(
  new URL("../../../supabase/migrations/20270101000000_invites.sql", import.meta.url),
  "utf8",
);
// Spec 009 amendment 3 re-created private.admin_raise and private.invite_raise with AD010 to AD012 and IV011.
const sqlDeactivation = readFileSync(
  new URL("../../../supabase/migrations/20270113000100_tenant_deactivation.sql", import.meta.url),
  "utf8",
);
const tenantId = "10000000-0000-0000-0000-000000000093";

describe("set_tenant_currency input", () => {
  it("accepts a tenant id and an ISO code", () => {
    expect(
      setTenantCurrencyInputSchema.safeParse({ tenant_id: tenantId, currency: "EUR" }).success,
    ).toBe(true);
  });
  it.each(["eur", "EU", "EURO", "ZZZ", "XAU", "", "E1R"])("rejects %j", (currency) => {
    expect(setTenantCurrencyInputSchema.safeParse({ tenant_id: tenantId, currency }).success).toBe(
      false,
    );
  });
  it("rejects a bad tenant id", () => {
    expect(
      setTenantCurrencyInputSchema.safeParse({ tenant_id: "bistro", currency: "EUR" }).success,
    ).toBe(false);
  });
  it("the list has no duplicates and includes RON, EUR, USD, JPY", () => {
    expect(new Set(ISO_4217_CODES).size).toBe(ISO_4217_CODES.length);
    for (const c of ["RON", "EUR", "USD", "JPY"])
      expect(isoCurrencyCodeSchema.safeParse(c).success).toBe(true);
  });
  it("the list matches the migration's allow-list", () => {
    const m = /select unnest\(string_to_array\(\s*([\s\S]*?), ' '\)\);/.exec(sql);
    expect(m).not.toBeNull();
    const fromSql = [...m![1]!.matchAll(/'([A-Z ]+?)\s?'/g)]
      .map((x) => x[1]!)
      .join(" ")
      .split(/\s+/)
      .filter(Boolean);
    expect([...ISO_4217_CODES].sort()).toEqual(fromSql.sort());
  });
});

describe("admin error codes (parity with private.admin_raise)", () => {
  it("each code and SQLSTATE appears in the migration", () => {
    for (const [message, state] of Object.entries(ADMIN_ERROR_CODES))
      expect(sqlDeactivation).toContain(`when '${message}' then '${state}'`);
  });
  it("the amendment 2 codes are declared in the later migration", () => {
    for (const m of [
      "slug_reserved",
      "slug_taken",
      "tenant_not_empty",
      "invite_exists",
      "invite_not_open",
    ])
      expect(sql2).toContain(
        `when '${m}' then '${ADMIN_ERROR_CODES[m as keyof typeof ADMIN_ERROR_CODES]}'`,
      );
  });
  it("the earlier migrations still declare the codes they introduced", () => {
    for (const m of ["forbidden", "invalid_input", "not_found", "open_orders"])
      expect(sql).toContain(
        `when '${m}' then '${ADMIN_ERROR_CODES[m as keyof typeof ADMIN_ERROR_CODES]}'`,
      );
  });
  it("the spec 010 codes are declared in the latest migration", () => {
    for (const m of ["invite_rate_limited", "invite_demo_account"] as const)
      expect(sql3).toContain(`when '${m}' then '${ADMIN_ERROR_CODES[m]}'`);
  });
  it("the SQLSTATEs are all distinct", () => {
    const states = Object.values(ADMIN_ERROR_CODES);
    expect(new Set(states).size).toBe(states.length);
  });
});

describe("admin tenant row", () => {
  const row = {
    id: tenantId,
    name: "E2E Format",
    slug: "e2e-format",
    timezone: "Europe/Bucharest",
    plan_code: "full",
    is_demo: false,
    created_at: "2026-12-29T10:00:00.123456+00:00",
    owner_state: "has_owner",
    total_count: 1,
    currency: "RON",
    currency_symbol: "lei",
    symbol_position: "suffix",
    symbol_space: true,
    decimal_separator: ",",
    thousands_separator: ".",
    billing_period: "monthly",
    next_billing_on: "2027-03-31",
    billing_anchor_day: 31,
    complimentary: false,
    deactivated_at: null,
    billing_state: "ok",
    billing_days: 21,
  };
  it("parses a row", () => {
    expect(adminTenantRowSchema.safeParse(row).success).toBe(true);
  });
  it("parses a complimentary, a not set and a deactivated row", () => {
    const none = {
      billing_period: null,
      next_billing_on: null,
      billing_anchor_day: null,
      billing_days: null,
    };
    expect(
      adminTenantRowSchema.safeParse({
        ...row,
        ...none,
        complimentary: true,
        billing_state: "complimentary",
      }).success,
    ).toBe(true);
    expect(
      adminTenantRowSchema.safeParse({ ...row, ...none, billing_state: "not_set" }).success,
    ).toBe(true);
    expect(
      adminTenantRowSchema.safeParse({ ...row, deactivated_at: "2027-01-02T10:00:00+00:00" })
        .success,
    ).toBe(true);
  });
  it("rejects a bad billing field", () => {
    expect(adminTenantRowSchema.safeParse({ ...row, billing_period: "weekly" }).success).toBe(
      false,
    );
    expect(adminTenantRowSchema.safeParse({ ...row, billing_state: "late" }).success).toBe(false);
    expect(adminTenantRowSchema.safeParse({ ...row, next_billing_on: "31/03/2027" }).success).toBe(
      false,
    );
    expect(adminTenantRowSchema.safeParse({ ...row, billing_anchor_day: 32 }).success).toBe(false);
  });
  it("rejects a bad plan, currency or position", () => {
    expect(adminTenantRowSchema.safeParse({ ...row, plan_code: "gold" }).success).toBe(false);
    expect(adminTenantRowSchema.safeParse({ ...row, currency: "ron" }).success).toBe(false);
    expect(adminTenantRowSchema.safeParse({ ...row, symbol_position: "middle" }).success).toBe(
      false,
    );
  });
  it("the result of set_tenant_currency is a money format", () => {
    expect(
      setTenantCurrencyResultSchema.safeParse({
        currency: "EUR",
        currency_symbol: "EUR",
        symbol_position: "suffix",
        symbol_space: true,
        decimal_separator: ",",
        thousands_separator: ".",
      }).success,
    ).toBe(true);
  });
});

const id2 = "20000000-0000-0000-0000-000000000094";
const ts = "2026-12-30T10:00:00.123456+00:00";

describe("create restaurant input", () => {
  const ok = {
    name: "Casa Noua",
    slug: "casa-noua",
    timezone: "Europe/Bucharest",
    currency: "RON",
    plan_code: "menu",
  };
  it("accepts a valid form and trims the name", () => {
    const r = adminCreateTenantInputSchema.safeParse({ ...ok, name: "  Casa Noua " });
    expect(r.success && r.data.name).toBe("Casa Noua");
  });
  it.each([
    ["name", ""],
    ["name", "   "],
    ["name", "n".repeat(81)],
    ["slug", "ab"],
    ["slug", "a".repeat(41)],
    ["slug", "Casa"],
    ["slug", "a--b"],
    ["slug", "-abc"],
    ["slug", "abc-"],
    ["slug", "a_b_c"],
    ["timezone", "Mars/Base"],
    ["currency", "ron"],
    ["currency", "XXX"],
    ["plan_code", "gold"],
    ["plan_code", undefined],
  ])("rejects %s = %j", (field, value) => {
    expect(adminCreateTenantInputSchema.safeParse({ ...ok, [field]: value }).success).toBe(false);
  });
  it("accepts a name of 80 and a slug of 3 and of 40", () => {
    expect(adminCreateTenantInputSchema.safeParse({ ...ok, name: "n".repeat(80) }).success).toBe(
      true,
    );
    expect(adminCreateTenantInputSchema.safeParse({ ...ok, slug: "abc" }).success).toBe(true);
    expect(adminCreateTenantInputSchema.safeParse({ ...ok, slug: "a".repeat(40) }).success).toBe(
      true,
    );
  });
  it("leaves reserved slugs to the database (slug_reserved)", () => {
    expect(adminCreateTenantInputSchema.safeParse({ ...ok, slug: "login" }).success).toBe(true);
  });
});

describe("reserved slugs", () => {
  it("the list and the prefix match private.is_reserved_slug", () => {
    const m = /select p_slug in \(([^)]*)\)\s*or p_slug like '([^']*)'/.exec(sql2);
    expect(m).not.toBeNull();
    const fromSql = [...m![1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!);
    expect([...RESERVED_TENANT_SLUGS].sort()).toEqual(fromSql.sort());
    expect(m![2]).toBe("e2e-%");
  });
  it("isReservedTenantSlug", () => {
    for (const s of ["www", "demo", "r", "e2e-menu", "e2e-run-1"])
      expect(isReservedTenantSlug(s)).toBe(true);
    for (const s of ["bistro", "run-e2e-1", "e2e", "apps"])
      expect(isReservedTenantSlug(s)).toBe(false);
  });
});

describe("other admin inputs", () => {
  it("update: id, name, timezone", () => {
    const v = { tenant_id: tenantId, name: "A", timezone: "UTC" };
    expect(adminUpdateTenantInputSchema.safeParse(v).success).toBe(true);
    expect(adminUpdateTenantInputSchema.safeParse({ ...v, name: " " }).success).toBe(false);
    expect(adminUpdateTenantInputSchema.safeParse({ ...v, tenant_id: "x" }).success).toBe(false);
    expect("slug" in adminUpdateTenantInputSchema.shape).toBe(false);
  });
  it("delete and invite id take a uuid", () => {
    expect(adminDeleteTenantInputSchema.safeParse({ tenant_id: tenantId }).success).toBe(true);
    expect(adminDeleteTenantInputSchema.safeParse({ tenant_id: "x" }).success).toBe(false);
    expect(adminInviteIdInputSchema.safeParse({ invite_id: id2 }).success).toBe(true);
    expect(adminInviteIdInputSchema.safeParse({}).success).toBe(false);
  });
  it("invite: the email is trimmed and lower-cased", () => {
    const r = adminInviteOwnerInputSchema.safeParse({
      tenant_id: tenantId,
      email: "  New.Owner@Test.Local ",
    });
    expect(r.success && r.data.email).toBe("new.owner@test.local");
    for (const email of ["", "nope", "a@b", "a b@c.de", "x".repeat(320) + "@a.de"])
      expect(adminInviteOwnerInputSchema.safeParse({ tenant_id: tenantId, email }).success).toBe(
        false,
      );
  });
  it("plan: only a known plan", () => {
    expect(
      adminSetTenantPlanInputSchema.safeParse({ tenant_id: tenantId, plan_code: "service" })
        .success,
    ).toBe(true);
    expect(
      adminSetTenantPlanInputSchema.safeParse({ tenant_id: tenantId, plan_code: "gold" }).success,
    ).toBe(false);
  });
  it("list: defaults to 50 rows from 0, bounds the paging", () => {
    const r = adminListTenantsInputSchema.parse({});
    expect([r.limit, r.offset]).toEqual([50, 0]);
    expect(adminListTenantsInputSchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(adminListTenantsInputSchema.safeParse({ limit: 201 }).success).toBe(false);
    expect(adminListTenantsInputSchema.safeParse({ offset: -1 }).success).toBe(false);
    expect(adminListTenantsInputSchema.safeParse({ search: "x".repeat(81) }).success).toBe(false);
  });
});

describe("admin row schemas", () => {
  const invite = {
    id: id2,
    tenant_id: tenantId,
    email: "a@b.co",
    role: "owner",
    invited_by: tenantId,
    created_at: ts,
    sent_at: null,
    expires_at: null,
    accepted_at: null,
    revoked_at: null,
  };
  it("an invite row, with nulls, and the computed state", () => {
    expect(tenantInviteSchema.safeParse({ ...invite, updated_at: ts }).success).toBe(true);
    for (const state of INVITE_STATES)
      expect(adminInviteRowSchema.safeParse({ ...invite, state }).success).toBe(true);
    expect(adminInviteRowSchema.safeParse({ ...invite, state: "pending" }).success).toBe(false);
    // spec 006: staff invites carry the other staff roles; an unknown role is still refused
    expect(
      tenantInviteSchema.safeParse({ ...invite, updated_at: ts, role: "manager" }).success,
    ).toBe(true);
    expect(
      tenantInviteSchema.safeParse({ ...invite, updated_at: ts, role: "superuser" }).success,
    ).toBe(false);
  });
  it("owner states", () => {
    expect([...OWNER_STATES]).toEqual(["has_owner", "invite_open", "no_owner"]);
  });
  it("plan usage and the over-limit helper", () => {
    const row = {
      plan_code: "menu",
      plan_name: "Menu",
      sort_order: 1,
      max_staff: 3,
      max_areas: 1,
      staff_count: 4,
      area_count: 1,
      is_current: false,
    };
    expect(adminPlanUsageRowSchema.safeParse(row).success).toBe(true);
    expect(
      adminPlanUsageRowSchema.safeParse({ ...row, max_staff: null, max_areas: null }).success,
    ).toBe(true);
    expect(overLimits(row)).toEqual(["staff"]);
    expect(overLimits({ ...row, staff_count: 3, area_count: 2 })).toEqual(["areas"]);
    expect(overLimits({ ...row, max_staff: null, max_areas: null, staff_count: 99 })).toEqual([]);
  });
  it("an audit row", () => {
    const a = {
      id: id2,
      admin_user_id: tenantId,
      action: "create_tenant",
      tenant_id: tenantId,
      at: ts,
      details: { slug: "x" },
    };
    expect(adminAuditRowSchema.safeParse(a).success).toBe(true);
    expect(adminAuditRowSchema.safeParse({ ...a, details: "x" }).success).toBe(false);
  });
  it("the tenant row returned by create and update", () => {
    const t = {
      id: tenantId,
      name: "A",
      slug: "casa-noua",
      timezone: "UTC",
      plan_code: "menu",
      is_demo: false,
      created_at: ts,
      updated_at: ts,
      currency: "EUR",
      currency_symbol: "EUR",
      symbol_position: "suffix",
      symbol_space: true,
      decimal_separator: ",",
      thousands_separator: ".",
    };
    expect(adminTenantResultSchema.safeParse(t).success).toBe(true);
    expect(adminTenantResultSchema.safeParse({ ...t, is_demo: "no" }).success).toBe(false);
  });
});

describe("invite errors and sending (parity with 20270101000000_invites.sql)", () => {
  it("each accept_invite code and SQLSTATE appears in private.invite_raise", () => {
    // IV010 (member_turned_off) arrived with spec 006 and IV011 (tenant_deactivated) with spec 009 amendment 3,
    // which each re-created the helper
    for (const [message, state] of Object.entries(INVITE_ERROR_CODES))
      expect(sqlDeactivation).toContain(`when '${message}' then '${state}'`);
  });
  it("the SQLSTATEs are all distinct", () => {
    const states = Object.values(INVITE_ERROR_CODES);
    expect(new Set(states).size).toBe(states.length);
  });
  it("the send window and limit match the function", () => {
    expect(sql3).toContain(`expires_at = now() + interval '${INVITE_VALID_DAYS} days'`);
    expect(sql3).toContain("a.at > now() - interval '1 hour'");
    expect(sql3).toContain(`if v_sends >= ${INVITE_MAX_SENDS_PER_HOUR} then`);
  });
  it("a send result carries what the email needs", () => {
    const row = {
      id: id2,
      email: "owner@example.com",
      tenant_slug: "casa-noua",
      tenant_name: "Casa Noua",
      sent_at: ts,
      expires_at: "2027-01-06T10:00:00.123456+00:00",
    };
    expect(adminSendInviteResultSchema.safeParse(row).success).toBe(true);
    expect(adminSendInviteResultSchema.safeParse({ ...row, expires_at: null }).success).toBe(false);
  });
});

describe("amendment 3: billing, deactivation and usage schemas", () => {
  const tid = "20000000-0000-0000-0000-000000000099";
  it("set billing: complimentary, a period with a date, or neither", () => {
    const ok = (v: object) =>
      adminSetTenantBillingInputSchema.safeParse({ tenant_id: tid, ...v }).success;
    expect(ok({ billing_period: null, next_billing_on: null, complimentary: true })).toBe(true);
    expect(
      ok({ billing_period: "monthly", next_billing_on: "2027-01-31", complimentary: false }),
    ).toBe(true);
    expect(
      ok({ billing_period: "yearly", next_billing_on: "2028-02-29", complimentary: false }),
    ).toBe(true);
    expect(ok({ billing_period: null, next_billing_on: null, complimentary: false })).toBe(true);
  });
  it("set billing: refuses the shapes the database refuses", () => {
    const ok = (v: object) =>
      adminSetTenantBillingInputSchema.safeParse({ tenant_id: tid, ...v }).success;
    expect(
      ok({ billing_period: "monthly", next_billing_on: "2027-01-31", complimentary: true }),
    ).toBe(false);
    expect(ok({ billing_period: "monthly", next_billing_on: null, complimentary: false })).toBe(
      false,
    );
    expect(ok({ billing_period: null, next_billing_on: "2027-01-31", complimentary: false })).toBe(
      false,
    );
    expect(ok({ billing_period: null, next_billing_on: "2027-01-31", complimentary: true })).toBe(
      false,
    );
    expect(
      ok({ billing_period: "weekly", next_billing_on: "2027-01-31", complimentary: false }),
    ).toBe(false);
    expect(
      ok({ billing_period: "monthly", next_billing_on: "2027-02-30", complimentary: false }),
    ).toBe(false);
  });
  it("set billing: the date is between 2000 and 2100", () => {
    const ok = (d: string) =>
      adminSetTenantBillingInputSchema.safeParse({
        tenant_id: tid,
        billing_period: "monthly",
        next_billing_on: d,
        complimentary: false,
      }).success;
    expect(ok("2000-01-01")).toBe(true);
    expect(ok("2100-12-31")).toBe(true);
    expect(ok("1999-12-31")).toBe(false);
    expect(ok("2101-01-01")).toBe(false);
    expect(ok("9999-12-31")).toBe(false);
  });
  it("mark as paid carries the date the admin saw", () => {
    expect(
      adminMarkTenantPaidInputSchema.safeParse({
        tenant_id: tid,
        expected_next_billing_on: "2027-01-31",
      }).success,
    ).toBe(true);
    expect(adminMarkTenantPaidInputSchema.safeParse({ tenant_id: tid }).success).toBe(false);
    expect(
      adminMarkTenantPaidInputSchema.safeParse({
        tenant_id: tid,
        expected_next_billing_on: "tomorrow",
      }).success,
    ).toBe(false);
  });
  it("the billing result and the detail reader", () => {
    expect(
      adminTenantBillingResultSchema.safeParse({
        billing_period: "monthly",
        next_billing_on: "2027-02-28",
        billing_anchor_day: 31,
        complimentary: false,
      }).success,
    ).toBe(true);
    expect(
      adminTenantBillingDetailSchema.safeParse({
        id: tid,
        slug: "casa-noua",
        name: "Casa Noua",
        created_at: ts,
        billing_period: null,
        next_billing_on: null,
        billing_anchor_day: null,
        complimentary: true,
        deactivated_at: null,
        billing_state: "complimentary",
        billing_days: null,
        last_paid_at: null,
        last_paid_by: null,
      }).success,
    ).toBe(true);
  });
  it("deactivation: a reason is trimmed, optional and at most 200 characters", () => {
    const parse = (reason?: string) =>
      adminSetTenantActiveInputSchema.safeParse({ tenant_id: tid, active: false, reason });
    expect(parse()).toMatchObject({ success: true });
    expect(parse("  Stopped paying ")).toMatchObject({
      success: true,
      data: { reason: "Stopped paying" },
    });
    expect(parse("   ")).toMatchObject({ success: true, data: { reason: undefined } });
    expect(parse("x".repeat(200)).success).toBe(true);
    expect(parse("x".repeat(201)).success).toBe(false);
    expect(adminSetTenantActiveInputSchema.safeParse({ tenant_id: tid }).success).toBe(false);
  });
  it("the deactivation impact is four counts", () => {
    expect(
      adminDeactivationImpactSchema.safeParse({
        open_orders: 1,
        upcoming_bookings: 2,
        waiting_queue: 0,
        active_staff: 3,
      }).success,
    ).toBe(true);
    expect(
      adminDeactivationImpactSchema.safeParse({
        open_orders: -1,
        upcoming_bookings: 2,
        waiting_queue: 0,
        active_staff: 3,
      }).success,
    ).toBe(false);
  });
  it("usage input: only 7, 30 or 90 days", () => {
    for (const days of [7, 30, 90])
      expect(adminUsageInputSchema.safeParse({ days }).success).toBe(true);
    for (const days of [0, 1, 14, 31, 91, "30"])
      expect(adminUsageInputSchema.safeParse({ days }).success).toBe(false);
    expect(adminUsageInputSchema.safeParse({ days: 30, tenant_id: tid }).success).toBe(true);
    expect(adminUsageInputSchema.safeParse({ days: 30, tenant_id: "nope" }).success).toBe(false);
  });
  it("a usage row keeps revenue per currency and a null staff limit", () => {
    const row = {
      tenant_id: tid,
      slug: "casa-noua",
      name: "Casa Noua",
      created_at: ts,
      plan_code: "full",
      is_demo: false,
      active: true,
      complimentary: false,
      billing_state: "ok",
      orders: 4,
      revenue: { RON: 16500, EUR: 4000 },
      reservations: 3,
      queue_joins: 3,
      outbox_messages: 4,
      outbox_by_status: { sent: 2, queued: 2 },
      active_staff: 2,
      max_staff: null,
      menu_items: 2,
      tables: 2,
      last_activity_at: null,
    };
    expect(adminUsageRowSchema.safeParse(row).success).toBe(true);
    expect(adminUsageRowSchema.safeParse({ ...row, revenue: { ron: 1 } }).success).toBe(false);
    expect(adminUsageRowSchema.safeParse({ ...row, revenue: { RON: 1.5 } }).success).toBe(false);
    expect(adminUsageRowSchema.safeParse({ ...row, orders: -1 }).success).toBe(false);
  });
  it("history: 1 to 24 months, one row per month", () => {
    for (const months of [1, 12, 24])
      expect(adminUsageHistoryInputSchema.safeParse({ months }).success).toBe(true);
    for (const months of [0, 25, 1.5])
      expect(adminUsageHistoryInputSchema.safeParse({ months }).success).toBe(false);
    expect(
      adminUsageHistoryRowSchema.safeParse({
        month: "2027-01-01",
        restaurants: 2,
        orders: 16,
        reservations: 3,
        queue_joins: 6,
        outbox_messages: 9,
        revenue: { RON: 1600 },
      }).success,
    ).toBe(true);
  });
  it("the list input takes the status and billing filters", () => {
    expect(
      adminListTenantsInputSchema.safeParse({ status: "deactivated", billing: "overdue" }).success,
    ).toBe(true);
    expect(adminListTenantsInputSchema.safeParse({ status: "gone" }).success).toBe(false);
    expect(adminListTenantsInputSchema.safeParse({ billing: "ok" }).success).toBe(false);
  });
});
