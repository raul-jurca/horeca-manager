import Link from "next/link";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Button, Input, buttonClasses } from "@/components/ui";

/**
 * Search by name or slug. A plain GET form to `/admin`, so it works without JavaScript and the result is a
 * link that can be shared or reloaded.
 */
export function TenantSearch({ query }: { query: string }) {
  const c = ADMIN_COPY.tenants.search;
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
      <Button type="submit" variant="outline">
        {c.submit}
      </Button>
      {query ? (
        <Link href="/admin" className={buttonClasses({ variant: "ghost", size: "md" })}>
          {c.clear}
        </Link>
      ) : null}
    </form>
  );
}
