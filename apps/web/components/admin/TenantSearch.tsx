import Link from "next/link";
import { BILLING_FILTERS, TENANT_STATUS_FILTERS } from "@repo/shared";
import { DEFAULT_BILLING_FILTER, DEFAULT_STATUS_FILTER } from "@/lib/admin/list-params";
import type { BillingFilter, TenantStatusFilter } from "@repo/shared";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Button, Input, Select, buttonClasses } from "@/components/ui";

/**
 * Search by name or slug, and the status and billing filters (spec 009 amendment 3, AC 6 and 13). A plain GET form to
 * `/admin`, so it works without JavaScript and the result is a link that can be shared or reloaded. Submitting always
 * goes back to page 1.
 */
export function TenantSearch({
  query,
  status = DEFAULT_STATUS_FILTER,
  billing = DEFAULT_BILLING_FILTER,
}: {
  query: string;
  status?: TenantStatusFilter;
  billing?: BillingFilter;
}) {
  const c = ADMIN_COPY.tenants.search;
  const f = ADMIN_COPY.tenants.filters;
  const filtering =
    query !== "" || status !== DEFAULT_STATUS_FILTER || billing !== DEFAULT_BILLING_FILTER;
  return (
    <form action="/admin" method="get" role="search" className="flex flex-wrap items-end gap-3">
      <div className="min-w-0 flex-1 basis-64">
        <Input
          id="tenant-search"
          name="q"
          type="search"
          label={c.label}
          defaultValue={query}
          maxLength={80}
          autoComplete="off"
        />
      </div>
      <div className="w-full min-w-0 sm:w-44">
        <Select id="tenant-status" name="status" label={f.status} defaultValue={status}>
          {TENANT_STATUS_FILTERS.map((v) => (
            <option key={v} value={v}>
              {f.statusOptions[v]}
            </option>
          ))}
        </Select>
      </div>
      <div className="w-full min-w-0 sm:w-44">
        <Select id="tenant-billing" name="billing" label={f.billing} defaultValue={billing}>
          {BILLING_FILTERS.map((v) => (
            <option key={v} value={v}>
              {f.billingOptions[v]}
            </option>
          ))}
        </Select>
      </div>
      <Button type="submit" variant="outline">
        {c.submit}
      </Button>
      {filtering ? (
        <Link href="/admin" className={buttonClasses({ variant: "ghost", size: "md" })}>
          {c.clear}
        </Link>
      ) : null}
    </form>
  );
}
