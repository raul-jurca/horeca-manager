import { ADMIN_LIST_PAGE_SIZE } from "@repo/shared";

export type AdminListParams = { search: string; page: number };

const first = (v: string | string[] | undefined): string | undefined =>
  Array.isArray(v) ? v[0] : v;

/**
 * `?q=` and `?page=` of the tenant list. Anything unusable falls back: no search, page 1. The search
 * is trimmed and cut at 80 characters, the database limit of the field.
 */
export function parseAdminListParams(sp: {
  q?: string | string[];
  page?: string | string[];
}): AdminListParams {
  const search = (first(sp.q) ?? "").trim().slice(0, 80);
  const raw = first(sp.page);
  const n = raw !== undefined && /^\d{1,6}$/.test(raw) ? Number(raw) : 1;
  return { search, page: n >= 1 ? n : 1 };
}

/** Row offset of a 1-based page. */
export function pageOffset(page: number): number {
  return (page - 1) * ADMIN_LIST_PAGE_SIZE;
}

/** `/admin?q=...&page=...`, leaving out the defaults. */
export function adminListHref({ search, page }: AdminListParams): string {
  const q = new URLSearchParams();
  if (search) q.set("q", search);
  if (page > 1) q.set("page", String(page));
  const s = q.toString();
  return s ? `/admin?${s}` : "/admin";
}
