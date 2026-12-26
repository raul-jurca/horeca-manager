import Link from "next/link";
import { PLAN_NAMES, type AdminTenantRow } from "@repo/shared";
import type { ReactNode } from "react";
import { moneyFormatSummary } from "@/lib/admin/format-summary";
import { formatAdminDate } from "@/lib/admin/format-date";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { BillingBadge } from "./BillingBadge";
import { DeactivatedBadge } from "./DeactivatedBadge";
import {
  AlertIcon,
  Badge,
  CheckIcon,
  ClockIcon,
  buttonClasses,
  type BadgeTone,
  type DataTableColumn,
} from "@/components/ui";

/** Owner state as text, an icon and a tone: never colour alone. */
const OWNER_BADGE: Record<AdminTenantRow["owner_state"], { tone: BadgeTone; icon: ReactNode }> = {
  has_owner: { tone: "success", icon: <CheckIcon size={14} aria-hidden="true" /> },
  invite_open: { tone: "info", icon: <ClockIcon size={14} aria-hidden="true" /> },
  no_owner: { tone: "warning", icon: <AlertIcon size={14} aria-hidden="true" /> },
};

const c = ADMIN_COPY.tenants;

/**
 * The columns of the restaurants table. `TenantList` renders them and the `/admin` `loading.tsx` draws the same
 * layout through `DataTableSkeleton`, so the placeholder and the table have the same columns. On a phone only the
 * name, the plan, the owner state and the Details link stay; the rest shows from `md` or `lg` up.
 */
export const TENANT_COLUMNS: readonly DataTableColumn<AdminTenantRow>[] = [
  {
    key: "name",
    header: c.columns.name,
    cell: (t) => (
      <span className="flex flex-wrap items-center gap-2">
        {t.name}
        {t.is_demo ? <Badge tone="info">{c.demo}</Badge> : null}
        {t.deactivated_at ? <DeactivatedBadge /> : null}
      </span>
    ),
  },
  {
    key: "slug",
    header: c.columns.slug,
    hideBelow: "md",
    cell: (t) => <span className="font-mono">{t.slug}</span>,
  },
  { key: "plan", header: c.columns.plan, cell: (t) => PLAN_NAMES[t.plan_code] },
  {
    key: "owner",
    header: c.columns2.owner,
    cell: (t) => (
      <Badge tone={OWNER_BADGE[t.owner_state].tone} icon={OWNER_BADGE[t.owner_state].icon}>
        {c.ownerState[t.owner_state]}
      </Badge>
    ),
  },
  {
    key: "billing",
    header: c.columns2.billing,
    hideBelow: "md",
    cell: (t) => (
      <span className="flex flex-col items-start gap-1">
        <BillingBadge state={t.billing_state} days={t.billing_days} />
        {t.next_billing_on ? (
          <time dateTime={t.next_billing_on} className="text-body-sm text-ink-muted">
            {formatAdminDate(t.next_billing_on)}
          </time>
        ) : null}
      </span>
    ),
  },
  { key: "timezone", header: c.columns.timezone, hideBelow: "lg", cell: (t) => t.timezone },
  {
    key: "created",
    header: c.columns2.created,
    hideBelow: "lg",
    cell: (t) => <time dateTime={t.created_at}>{formatAdminDate(t.created_at)}</time>,
  },
  {
    key: "format",
    header: c.columns.format,
    hideBelow: "md",
    cell: (t) => (
      <span className="font-mono whitespace-nowrap tabular-nums">{moneyFormatSummary(t)}</span>
    ),
  },
  {
    key: "actions",
    header: c.details,
    headerHidden: true,
    align: "end",
    cell: (t) => (
      <Link
        href={`/admin/tenants/${t.id}`}
        aria-label={c.open(t.name)}
        className={buttonClasses({ variant: "outline", size: "sm" })}
      >
        {c.details}
      </Link>
    ),
  },
];
