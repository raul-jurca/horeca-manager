import { beforeEach, describe, expect, it, vi } from "vitest";

const T = "11111111-1111-4111-8111-111111111111";
const USER = "55555555-5555-4555-8555-555555555555";

const m = vi.hoisted(() => ({
  calls: [] as string[],
  rpc: vi.fn(),
  slugRead: vi.fn(),
  guard: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  updateTag: (tag: string) => m.calls.push(`updateTag:${tag}`),
  revalidateTag: () => {
    throw new Error("a Server Action must use updateTag");
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => m.slugRead() }) }) }),
  }),
}));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    rpc: (name: string, args?: unknown) => {
      m.calls.push(`rpc:${name}`);
      return m.rpc(name, args);
    },
  }),
}));
vi.mock("@/lib/auth/require-admin", () => ({ requireAdminResult: m.guard }));

import {
  getTenantDeactivationImpact,
  markTenantPaid,
  setTenantActive,
  setTenantBilling,
} from "./billing-actions";

const tags = () => m.calls.filter((c) => c.startsWith("updateTag:"));
const dbError = (code: string) => ({ data: null, error: { code, message: "db text" } });
const billingRow = {
  billing_period: "monthly",
  next_billing_on: "2027-02-28",
  billing_anchor_day: 31,
  complimentary: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.calls.length = 0;
  m.guard.mockResolvedValue({ ok: true, data: { userId: USER, email: "a@platform.test" } });
  m.rpc.mockResolvedValue({ data: [billingRow], error: null });
  m.slugRead.mockResolvedValue({ data: { slug: "run-xyz" }, error: null });
});

const calls: [string, (input: unknown) => Promise<unknown>, unknown][] = [
  [
    "setTenantBilling",
    setTenantBilling,
    {
      tenant_id: T,
      billing_period: "monthly",
      next_billing_on: "2027-01-31",
      complimentary: false,
    },
  ],
  ["markTenantPaid", markTenantPaid, { tenant_id: T, expected_next_billing_on: "2027-01-31" }],
  ["setTenantActive", setTenantActive, { tenant_id: T, active: false }],
  ["getTenantDeactivationImpact", getTenantDeactivationImpact, { tenant_id: T }],
];

describe("every billing and deactivation action", () => {
  it.each(calls)(
    "%s returns the guard's error and does nothing else",
    async (_n, action, input) => {
      for (const error of ["signed_out", "forbidden", "reauth_required", "unavailable"] as const) {
        m.guard.mockResolvedValue({ ok: false, error });
        expect(await action(input)).toEqual({ ok: false, error });
      }
      expect(m.rpc).not.toHaveBeenCalled();
      expect(tags()).toEqual([]);
    },
  );

  it.each(calls)("%s rejects bad input before any database call", async (_n, action) => {
    for (const bad of [null, undefined, {}, "x", { tenant_id: "nope" }]) {
      expect(await action(bad)).toEqual({ ok: false, error: "invalid_input" });
    }
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each(calls)(
    "%s maps database errors to codes, never the database text",
    async (_n, action, input) => {
      m.rpc.mockResolvedValue(dbError("XX000"));
      const res = await action(input);
      expect(res).toEqual({ ok: false, error: "unavailable" });
      expect(JSON.stringify(res)).not.toContain("db text");
      expect(tags()).toEqual([]);
    },
  );

  it.each(calls)(
    "%s sends the admin id of the guard, never one from the input",
    async (_n, action, input) => {
      await action({
        ...(input as object),
        p_admin_user_id: "99999999-9999-4999-8999-999999999999",
      });
      const args = m.rpc.mock.calls[0]?.[1] as Record<string, unknown> | undefined;
      expect(args?.p_admin_user_id).toBe(USER);
    },
  );
});

describe("setTenantBilling", () => {
  it("sets a period and a date, and returns the four fields", async () => {
    const res = await setTenantBilling({
      tenant_id: T,
      billing_period: "monthly",
      next_billing_on: "2027-01-31",
      complimentary: false,
    });
    expect(res).toEqual({ ok: true, data: billingRow });
    expect(m.rpc).toHaveBeenCalledWith("admin_set_tenant_billing", {
      p_admin_user_id: USER,
      p_tenant_id: T,
      p_billing_period: "monthly",
      p_next_billing_on: "2027-01-31",
      p_complimentary: false,
    });
    expect(tags()).toEqual([]);
  });

  it("sends nulls for complimentary and for 'Billing not set'", async () => {
    await setTenantBilling({
      tenant_id: T,
      billing_period: null,
      next_billing_on: null,
      complimentary: true,
    });
    expect(m.rpc).toHaveBeenLastCalledWith(
      "admin_set_tenant_billing",
      expect.objectContaining({
        p_billing_period: null,
        p_next_billing_on: null,
        p_complimentary: true,
      }),
    );
    await setTenantBilling({
      tenant_id: T,
      billing_period: null,
      next_billing_on: null,
      complimentary: false,
    });
    expect(m.rpc).toHaveBeenLastCalledWith(
      "admin_set_tenant_billing",
      expect.objectContaining({
        p_billing_period: null,
        p_next_billing_on: null,
        p_complimentary: false,
      }),
    );
  });

  it.each([
    [
      "a period without a date",
      { billing_period: "monthly", next_billing_on: null, complimentary: false },
    ],
    [
      "a date without a period",
      { billing_period: null, next_billing_on: "2027-01-31", complimentary: false },
    ],
    [
      "complimentary with a date",
      { billing_period: null, next_billing_on: "2027-01-31", complimentary: true },
    ],
    [
      "complimentary with a period",
      { billing_period: "yearly", next_billing_on: null, complimentary: true },
    ],
    [
      "a date out of range",
      { billing_period: "monthly", next_billing_on: "1999-12-31", complimentary: false },
    ],
    [
      "an impossible date",
      { billing_period: "monthly", next_billing_on: "2027-02-30", complimentary: false },
    ],
    [
      "an unknown period",
      { billing_period: "weekly", next_billing_on: "2027-01-31", complimentary: false },
    ],
  ])("refuses %s", async (_n, body) => {
    expect(await setTenantBilling({ tenant_id: T, ...body })).toEqual({
      ok: false,
      error: "invalid_input",
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("answers unavailable for an unexpected row", async () => {
    m.rpc.mockResolvedValue({ data: [{ billing_period: "daily" }], error: null });
    expect(
      await setTenantBilling({
        tenant_id: T,
        billing_period: null,
        next_billing_on: null,
        complimentary: false,
      }),
    ).toEqual({ ok: false, error: "unavailable" });
  });
});

describe("markTenantPaid", () => {
  it("sends the date the admin saw and returns the new fields", async () => {
    expect(await markTenantPaid({ tenant_id: T, expected_next_billing_on: "2027-01-31" })).toEqual({
      ok: true,
      data: billingRow,
    });
    expect(m.rpc).toHaveBeenCalledWith("admin_mark_tenant_paid", {
      p_admin_user_id: USER,
      p_tenant_id: T,
      p_expected_next_billing_on: "2027-01-31",
    });
  });

  it("maps AD012 to stale_billing, so a second click never moves the date twice", async () => {
    m.rpc.mockResolvedValue(dbError("AD012"));
    expect(await markTenantPaid({ tenant_id: T, expected_next_billing_on: "2027-01-31" })).toEqual({
      ok: false,
      error: "stale_billing",
    });
  });

  it("refuses a date that is not ISO", async () => {
    expect(await markTenantPaid({ tenant_id: T, expected_next_billing_on: "31/01/2027" })).toEqual({
      ok: false,
      error: "invalid_input",
    });
  });
});

describe("setTenantActive", () => {
  it("deactivates with a reason, then drops the tenant and tenants tags", async () => {
    m.rpc.mockResolvedValue({ data: "2027-01-05T10:00:00+00:00", error: null });
    expect(
      await setTenantActive({ tenant_id: T, active: false, reason: "  asked to pause  " }),
    ).toEqual({ ok: true, data: { deactivated_at: "2027-01-05T10:00:00+00:00" } });
    expect(m.rpc).toHaveBeenCalledWith("admin_set_tenant_active", {
      p_admin_user_id: USER,
      p_tenant_id: T,
      p_active: false,
      p_reason: "asked to pause",
    });
    expect(m.calls).toEqual([
      "rpc:admin_set_tenant_active",
      "updateTag:tenant:run-xyz",
      `updateTag:tenant:${T}:menu`,
      `updateTag:tenant:${T}:hours`,
      "updateTag:tenants",
    ]);
  });

  it("reactivates (no reason is kept) and returns null", async () => {
    m.rpc.mockResolvedValue({ data: null, error: null });
    expect(await setTenantActive({ tenant_id: T, active: true, reason: "ignored" })).toEqual({
      ok: true,
      data: { deactivated_at: null },
    });
    expect(m.rpc).toHaveBeenCalledWith(
      "admin_set_tenant_active",
      expect.objectContaining({ p_active: true, p_reason: null }),
    );
    expect(tags()).toContain("updateTag:tenants");
  });

  it("sends no reason when the box is empty", async () => {
    m.rpc.mockResolvedValue({ data: "2027-01-05T10:00:00+00:00", error: null });
    await setTenantActive({ tenant_id: T, active: false, reason: "   " });
    expect(m.rpc).toHaveBeenCalledWith(
      "admin_set_tenant_active",
      expect.objectContaining({ p_reason: null }),
    );
  });

  it("refuses a reason over 200 characters", async () => {
    expect(await setTenantActive({ tenant_id: T, active: false, reason: "x".repeat(201) })).toEqual(
      {
        ok: false,
        error: "invalid_input",
      },
    );
  });

  it("maps the demo refusal (AD011) and an unknown tenant", async () => {
    m.rpc.mockResolvedValue(dbError("AD011"));
    expect(await setTenantActive({ tenant_id: T, active: false })).toEqual({
      ok: false,
      error: "tenant_is_demo",
    });
    expect(tags()).toEqual([]);
    m.slugRead.mockResolvedValue({ data: null, error: null });
    expect(await setTenantActive({ tenant_id: T, active: false })).toEqual({
      ok: false,
      error: "not_found",
    });
  });
});

describe("getTenantDeactivationImpact", () => {
  it("returns the four counts, and changes nothing", async () => {
    const counts = { open_orders: 2, upcoming_bookings: 5, waiting_queue: 1, active_staff: 4 };
    m.rpc.mockResolvedValue({ data: [counts], error: null });
    expect(await getTenantDeactivationImpact({ tenant_id: T })).toEqual({ ok: true, data: counts });
    expect(m.rpc).toHaveBeenCalledWith("admin_tenant_deactivation_impact", {
      p_admin_user_id: USER,
      p_tenant_id: T,
    });
    expect(tags()).toEqual([]);
  });

  it("maps a forbidden database answer", async () => {
    m.rpc.mockResolvedValue(dbError("42501"));
    expect(await getTenantDeactivationImpact({ tenant_id: T })).toEqual({
      ok: false,
      error: "forbidden",
    });
  });
});
