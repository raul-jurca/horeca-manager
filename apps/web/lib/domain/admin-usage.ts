import type { AdminUsageRow, RevenueByCurrency } from "@repo/shared";

/*
 * Platform admin usage (spec 009 amendment 3, AC 16). Pure functions over the rows of `admin_usage`: the overview's
 * totals and its two rankings are computed on the server from the definer's rows, never in the browser, and revenue is
 * summed per currency only (never across currencies).
 */

/** How many restaurants each ranking lists. */
export const RANKING_SIZE = 5;

/** The fields these functions read, so a test does not need a whole row. */
export type UsageRowLike = Pick<
  AdminUsageRow,
  | "tenant_id"
  | "created_at"
  | "is_demo"
  | "active"
  | "complimentary"
  | "billing_state"
  | "orders"
  | "reservations"
  | "queue_joins"
  | "revenue"
>;

/** Orders + reservations + queue joins in the window: what "active" means for a restaurant. */
export function activityOf(row: Pick<UsageRowLike, "orders" | "reservations" | "queue_joins">) {
  return row.orders + row.reservations + row.queue_joins;
}

/** Adds `b` to `a` per currency code. Returns a new object; codes are never merged with each other. */
export function addRevenue(a: RevenueByCurrency, b: RevenueByCurrency): RevenueByCurrency {
  const sum: RevenueByCurrency = { ...a };
  for (const [code, minor] of Object.entries(b)) sum[code] = (sum[code] ?? 0) + minor;
  return sum;
}

/** Currency codes of a revenue object, in a stable (alphabetical) order. */
export function revenueEntries(revenue: RevenueByCurrency): [string, number][] {
  return Object.entries(revenue).sort(([a], [b]) => a.localeCompare(b));
}

export type PlatformTotals = {
  restaurants: number;
  active: number;
  deactivated: number;
  complimentary: number;
  overdue: number;
  orders: number;
  reservations: number;
  queueJoins: number;
  revenue: RevenueByCurrency;
};

/**
 * The overview's counts and totals over every restaurant row. Deactivated and demo restaurants count in the totals
 * (the spec leaves them out of the rankings only).
 */
export function platformTotals(rows: readonly UsageRowLike[]): PlatformTotals {
  const totals: PlatformTotals = {
    restaurants: rows.length,
    active: 0,
    deactivated: 0,
    complimentary: 0,
    overdue: 0,
    orders: 0,
    reservations: 0,
    queueJoins: 0,
    revenue: {},
  };
  for (const r of rows) {
    if (r.active) totals.active += 1;
    else totals.deactivated += 1;
    if (r.complimentary) totals.complimentary += 1;
    if (r.billing_state === "overdue") totals.overdue += 1;
    totals.orders += r.orders;
    totals.reservations += r.reservations;
    totals.queueJoins += r.queue_joins;
    totals.revenue = addRevenue(totals.revenue, r.revenue);
  }
  return totals;
}

/** Oldest first; the id breaks a tie between two restaurants created at the same instant. */
function oldestFirst(a: UsageRowLike, b: UsageRowLike): number {
  const byAge = Date.parse(a.created_at) - Date.parse(b.created_at);
  if (byAge !== 0) return byAge;
  return a.tenant_id < b.tenant_id ? -1 : a.tenant_id > b.tenant_id ? 1 : 0;
}

/**
 * The most and the least active restaurants (AC 16). The demo and deactivated restaurants are left out of both. Ties go
 * to the oldest restaurant first, in both lists. A restaurant with no activity appears among the least active. With
 * fewer than twice `size` restaurants the two lists can share one.
 */
export function rankActivity<Row extends UsageRowLike>(
  rows: readonly Row[],
  size: number = RANKING_SIZE,
): { most: Row[]; least: Row[] } {
  const eligible = rows.filter((r) => r.active && !r.is_demo);
  const most = [...eligible]
    .sort((a, b) => activityOf(b) - activityOf(a) || oldestFirst(a, b))
    .slice(0, size);
  const least = [...eligible]
    .sort((a, b) => activityOf(a) - activityOf(b) || oldestFirst(a, b))
    .slice(0, size);
  return { most, least };
}

/** The usage window of `?days=`: 7, 30 or 90; anything else falls back to 30. */
export function parseUsageDays(raw: string | string[] | undefined): 7 | 30 | 90 {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v === "7" ? 7 : v === "90" ? 90 : 30;
}

/** "3 of 5", or "3 (no limit)" when the plan has no staff limit (`max_staff` null). */
export function staffLine(active: number, max: number | null): string {
  return max === null ? `${active} (no limit)` : `${active} of ${max}`;
}
