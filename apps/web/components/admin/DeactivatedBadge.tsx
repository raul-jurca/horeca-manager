import { formatAdminDate } from "@/lib/admin/format-date";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Badge, LockIcon } from "@/components/ui";

/** "Deactivated" with an icon, and the date when it is known (spec 009 amendment 3, AC 13). */
export function DeactivatedBadge({ at }: { at?: string | null }) {
  const c = ADMIN_COPY.tenants;
  return (
    <Badge tone="danger" icon={<LockIcon size={14} aria-hidden="true" />}>
      {at ? c.deactivatedOn(formatAdminDate(at)) : c.deactivated}
    </Badge>
  );
}
