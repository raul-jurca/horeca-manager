import Link from "next/link";
import { ADMIN_LIST_PAGE_SIZE, type BillingFilter, type TenantStatusFilter } from "@repo/shared";
import { adminListHref } from "@/lib/admin/list-params";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { buttonClasses } from "@/components/ui";

/** Previous / next links with a text status. Renders nothing when everything fits on one page. */
export function TenantPager({
  search,
  page,
  total,
  status,
  billing,
}: {
  search: string;
  page: number;
  total: number;
  status?: TenantStatusFilter;
  billing?: BillingFilter;
}) {
  const pages = Math.max(1, Math.ceil(total / ADMIN_LIST_PAGE_SIZE));
  if (pages <= 1) return null;
  const c = ADMIN_COPY.tenants.paging;
  const linkClass = buttonClasses({ variant: "outline", size: "sm" });
  return (
    <nav aria-label={c.label} className="flex flex-wrap items-center justify-between gap-3">
      {page > 1 ? (
        <Link
          rel="prev"
          href={adminListHref({ search, page: page - 1, status, billing })}
          className={linkClass}
        >
          {c.previous}
        </Link>
      ) : (
        <span aria-hidden="true" />
      )}
      <p className="text-body-sm text-ink-muted">{c.status(page, pages, total)}</p>
      {page < pages ? (
        <Link
          rel="next"
          href={adminListHref({ search, page: page + 1, status, billing })}
          className={linkClass}
        >
          {c.next}
        </Link>
      ) : (
        <span aria-hidden="true" />
      )}
    </nav>
  );
}
