import type { AdminTenantRow } from "@repo/shared";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { DataTable, EmptyState } from "@/components/ui";
import { TENANT_COLUMNS } from "./tenantColumns";

/**
 * The restaurants as a table (`DataTable`): on a phone it scrolls sideways with the name pinned, and only the
 * name, plan and the Details link stay in view.
 */
export function TenantList({
  tenants,
  search = "",
}: {
  tenants: AdminTenantRow[];
  search?: string;
}) {
  const c = ADMIN_COPY.tenants;
  return (
    <DataTable
      columns={TENANT_COLUMNS}
      rows={tenants}
      getRowKey={(t) => t.id}
      getRowTestId={(t) => `tenant-row-${t.slug}`}
      caption={c.title}
      captionHidden
      empty={<EmptyState title={search ? c.noResults(search) : c.empty} as="p" />}
    />
  );
}
