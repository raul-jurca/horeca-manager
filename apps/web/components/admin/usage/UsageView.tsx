import { USAGE_WINDOW_DAYS, type AdminUsageRow, type UsageWindowDays } from "@repo/shared";
import { Badge, Card, DescriptionList, LinkTabs, type DescriptionItem } from "@/components/ui";
import { staffLine } from "@/lib/domain/admin-usage";
import { formatAdminDateTime } from "@/lib/admin/format-date";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { RevenueList } from "./RevenueList";

/** The 7, 30 or 90 days switch: links to `?days=`, so the choice survives a reload and a shared link. */
export function UsageWindowSwitch({ tenantId, days }: { tenantId: string; days: UsageWindowDays }) {
  const c = ADMIN_COPY.usage;
  return (
    <LinkTabs
      label={c.windowLabel}
      active={String(days)}
      items={USAGE_WINDOW_DAYS.map((d) => ({
        id: String(d),
        label: c.window(d),
        href: `/admin/tenants/${tenantId}/usage?days=${d}`,
      }))}
    />
  );
}

/** The live counts of one restaurant over the chosen window (`admin_usage`), as a description list. */
export function UsageView({ usage, days }: { usage: AdminUsageRow; days: UsageWindowDays }) {
  const c = ADMIN_COPY.usage;
  const byStatus = Object.entries(usage.outbox_by_status).sort(([a], [b]) => a.localeCompare(b));
  const items: DescriptionItem[] = [
    {
      key: "status",
      term: c.status,
      details: (
        <Badge tone={usage.active ? "success" : "neutral"}>
          {usage.active ? c.active : c.deactivated}
        </Badge>
      ),
    },
    { key: "orders", term: c.orders, details: usage.orders },
    {
      key: "revenue",
      term: c.revenue,
      details: <RevenueList revenue={usage.revenue} empty={c.noRevenue} />,
    },
    { key: "reservations", term: c.reservations, details: usage.reservations },
    { key: "queue", term: c.queueJoins, details: usage.queue_joins },
    {
      key: "outbox",
      term: c.outbox,
      details: (
        <>
          <span>{usage.outbox_messages}</span>
          {byStatus.length > 0 && (
            <span className="ms-2 text-body-sm text-ink-muted">
              {byStatus.map(([status, n]) => c.outboxStatus(status, n)).join(", ")}
            </span>
          )}
        </>
      ),
    },
    { key: "staff", term: c.staff, details: staffLine(usage.active_staff, usage.max_staff) },
    { key: "menu", term: c.menuItems, details: usage.menu_items },
    { key: "tables", term: c.tables, details: usage.tables },
    {
      key: "last",
      term: c.lastActivity,
      details: usage.last_activity_at ? (
        <time dateTime={usage.last_activity_at}>{formatAdminDateTime(usage.last_activity_at)}</time>
      ) : (
        <span className="text-ink-muted">{c.noActivity}</span>
      ),
    },
  ];
  return (
    <Card as="section" aria-labelledby="usage-heading" className="space-y-3">
      <div className="space-y-1">
        <h2 id="usage-heading" className="text-heading font-semibold text-ink">
          {c.title}
        </h2>
        <p className="text-body-sm text-ink-muted">{c.windowHint(days)}</p>
      </div>
      <DescriptionList items={items} layout="inline" dense />
      <p className="text-body-sm text-ink-muted">{c.revenueNote}</p>
    </Card>
  );
}
