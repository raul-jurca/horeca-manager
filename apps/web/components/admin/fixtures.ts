import type { AdminTenantRow } from "@repo/shared";

/** A restaurant row as `admin_list_tenants` returns it, for component tests. */
export function tenantRow(over: Partial<AdminTenantRow> = {}): AdminTenantRow {
  return {
    id: "10000000-0000-0000-0000-000000000093",
    name: "E2E Format",
    slug: "e2e-format",
    timezone: "Europe/Bucharest",
    plan_code: "full",
    is_demo: false,
    created_at: "2026-12-29T10:00:00+00:00",
    owner_state: "has_owner",
    total_count: 1,
    currency: "RON",
    currency_symbol: "lei",
    symbol_position: "suffix",
    symbol_space: true,
    decimal_separator: ",",
    thousands_separator: ".",
    billing_period: null,
    next_billing_on: null,
    billing_anchor_day: null,
    complimentary: false,
    deactivated_at: null,
    billing_state: "not_set",
    billing_days: null,
    ...over,
  };
}
