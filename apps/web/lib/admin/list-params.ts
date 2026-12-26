import {
  ADMIN_LIST_PAGE_SIZE,
  BILLING_FILTERS,
  TENANT_STATUS_FILTERS,
  type BillingFilter,
  type TenantStatusFilter,
} from "@repo/shared";

export type AdminListParams = {
  search: string;
  page: number;
  /** `?status=`: Active is the default, so a link without it hides deactivated restaurants. */
  status: TenantStatusFilter;
  /** `?billing=`: all, due soon, overdue, complimentary or not set. */
  billing: BillingFilter;
};

export const DEFAULT_STATUS_FILTER: TenantStatusFilter = "active";
export const DEFAULT_BILLING_FILTER: BillingFilter = "all";

const first = (v: string | string[] | undefined): string | undefined =>
  Array.isArray(v) ? v[0] : v;

/** One of `allowed`, or `fallback` for a missing, repeated-garbage or unknown value. */
function oneOf<T extends string>(raw: string | undefined, allowed: readonly T[], fallback: T): T {
  return allowed.find((a) => a === raw) ?? fallback;
}

/**
 * `?q=`, `?page=`, `?status=` and `?billing=` of the tenant list. Anything unusable falls back: no search, page 1,
 * Active, All (spec 009 amendment 3, AC 6). The search is trimmed and cut at 80 characters, the database limit of the
 * field.
 */
export function parseAdminListParams(sp: {
  q?: string | string[];
  page?: string | string[];
  status?: string | string[];
  billing?: string | string[];
}): AdminListParams {
  const search = (first(sp.q) ?? "").trim().slice(0, 80);
  const raw = first(sp.page);
  const n = raw !== undefined && /^\d{1,6}$/.test(raw) ? Number(raw) : 1;
  return {
    search,
    page: n >= 1 ? n : 1,
    status: oneOf(first(sp.status), TENANT_STATUS_FILTERS, DEFAULT_STATUS_FILTER),
    billing: oneOf(first(sp.billing), BILLING_FILTERS, DEFAULT_BILLING_FILTER),
  };
}

/** Row offset of a 1-based page. */
export function pageOffset(page: number): number {
  return (page - 1) * ADMIN_LIST_PAGE_SIZE;
}

/** `/admin?q=...&status=...&billing=...&page=...`, leaving out the defaults. */
export function adminListHref({
  search,
  page,
  status = DEFAULT_STATUS_FILTER,
  billing = DEFAULT_BILLING_FILTER,
}: Pick<AdminListParams, "search" | "page"> &
  Partial<Pick<AdminListParams, "status" | "billing">>): string {
  const q = new URLSearchParams();
  if (search) q.set("q", search);
  if (status !== DEFAULT_STATUS_FILTER) q.set("status", status);
  if (billing !== DEFAULT_BILLING_FILTER) q.set("billing", billing);
  if (page > 1) q.set("page", String(page));
  const s = q.toString();
  return s ? `/admin?${s}` : "/admin";
}
