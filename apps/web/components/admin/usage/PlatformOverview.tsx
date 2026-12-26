import type { ReactNode } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import type { AdminUsageHistoryRow, AdminUsageRow } from "@repo/shared";
import { Card, DataTable, EmptyState, Notice, type DataTableColumn } from "@/components/ui";
import { getAdminUsageAll, getAdminUsageHistory } from "@/lib/admin/get-admin-usage";
import type { AdminContext } from "@/lib/auth/admin-types";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { activityOf, platformTotals, rankActivity } from "@/lib/domain/admin-usage";
import { RevenueList } from "./RevenueList";

/** The history table shows this many months (spec 009 amendment 3, AC 17). */
const HISTORY_MONTHS = 12;

const MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Card variant="ticket">
      <dt className="text-body-sm text-ink-muted">{label}</dt>
      <dd className="mt-0.5 min-h-8 text-heading font-semibold text-ink tabular-nums">
        {children}
      </dd>
    </Card>
  );
}

const rankingColumns: DataTableColumn<AdminUsageRow>[] = [
  {
    key: "name",
    header: ADMIN_COPY.overview.restaurant,
    cell: (r) => (
      <Link
        href={`/admin/tenants/${r.tenant_id}/usage`}
        aria-label={ADMIN_COPY.overview.openUsage(r.name)}
        className="inline-flex min-h-11 items-center rounded-md font-medium text-brand-ink underline focus-ring"
      >
        {r.name}
      </Link>
    ),
  },
  {
    key: "activity",
    header: ADMIN_COPY.overview.activity,
    align: "end",
    cell: (r) => <span className="tabular-nums">{activityOf(r)}</span>,
  },
];

function Ranking({
  title,
  rows,
  testId,
}: {
  title: string;
  rows: AdminUsageRow[];
  testId: string;
}) {
  return (
    <section aria-labelledby={`${testId}-h`} data-testid={testId} className="min-w-0 space-y-2">
      <h3 id={`${testId}-h`} className="text-label font-semibold text-ink">
        {title}
      </h3>
      <DataTable
        columns={rankingColumns}
        rows={rows}
        getRowKey={(r) => r.tenant_id}
        getRowTestId={(r) => `${testId}-${r.slug}`}
        caption={title}
        captionHidden
        dense
        empty={<EmptyState title={ADMIN_COPY.overview.rankingEmpty} as="p" compact />}
      />
    </section>
  );
}

const historyColumns: DataTableColumn<AdminUsageHistoryRow>[] = [
  {
    key: "month",
    header: ADMIN_COPY.overview.month,
    // `month` is "YYYY-MM-DD" (UTC), which `Date` parses as UTC midnight, and MONTH is pinned to UTC: do not localise.
    cell: (r) => <span className="font-medium">{MONTH.format(new Date(r.month))}</span>,
  },
  {
    key: "restaurants",
    header: ADMIN_COPY.overview.historyRestaurants,
    align: "end",
    hideBelow: "md",
    cell: (r) => <span className="tabular-nums">{r.restaurants}</span>,
  },
  {
    key: "orders",
    header: ADMIN_COPY.overview.orders,
    align: "end",
    cell: (r) => <span className="tabular-nums">{r.orders}</span>,
  },
  {
    key: "reservations",
    header: ADMIN_COPY.overview.reservations,
    align: "end",
    hideBelow: "md",
    cell: (r) => <span className="tabular-nums">{r.reservations}</span>,
  },
  {
    key: "queue",
    header: ADMIN_COPY.overview.queueJoins,
    align: "end",
    hideBelow: "md",
    cell: (r) => <span className="tabular-nums">{r.queue_joins}</span>,
  },
  {
    key: "outbox",
    header: ADMIN_COPY.overview.outbox,
    align: "end",
    hideBelow: "lg",
    cell: (r) => <span className="tabular-nums">{r.outbox_messages}</span>,
  },
  {
    key: "revenue",
    header: ADMIN_COPY.overview.revenue,
    align: "end",
    cell: (r) => <RevenueList revenue={r.revenue} empty="-" />,
  },
];

/**
 * The platform overview above the restaurant list (spec 009 amendment 3, AC 16, 17): counts, totals for the last 30
 * days, the two rankings and the "Last 12 months" history. Totals and ranking are computed here, on the server, from
 * the rows of `admin_usage`; the history comes from the nightly snapshots.
 */
export async function PlatformOverview({ admin }: { admin: AdminContext }) {
  const o = ADMIN_COPY.overview;
  let rows: AdminUsageRow[];
  let history: AdminUsageHistoryRow[];
  try {
    [rows, history] = await Promise.all([
      getAdminUsageAll(admin, 30),
      getAdminUsageHistory(admin, HISTORY_MONTHS),
    ]);
  } catch (error) {
    // A 403 or 404 from the loaders must still reach Next; any other failure leaves the restaurant list usable.
    unstable_rethrow(error);
    console.error("Failed to load the platform overview", error);
    return (
      <Notice tone="danger" data-testid="platform-overview-error">
        {o.loadError}
      </Notice>
    );
  }
  const totals = platformTotals(rows);
  const { most, least } = rankActivity(rows);
  return (
    <section
      aria-labelledby="overview-heading"
      data-testid="platform-overview"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="overview-heading" className="text-heading font-semibold text-ink">
          {o.heading}
        </h2>
        <p className="text-body-sm text-ink-muted">{o.period}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Figure label={o.restaurants}>{totals.restaurants}</Figure>
        <Figure label={o.active}>{totals.active}</Figure>
        <Figure label={o.deactivated}>{totals.deactivated}</Figure>
        <Figure label={o.complimentary}>{totals.complimentary}</Figure>
        <Figure label={o.overdue}>{totals.overdue}</Figure>
        <Figure label={o.orders}>{totals.orders}</Figure>
        <Figure label={o.reservations}>{totals.reservations}</Figure>
        <Figure label={o.queueJoins}>{totals.queueJoins}</Figure>
      </dl>
      <Card variant="ticket">
        <p className="text-body-sm text-ink-muted">{o.revenue}</p>
        <div data-testid="overview-revenue" className="mt-1">
          <RevenueList revenue={totals.revenue} empty={o.noRevenue} />
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Ranking title={o.mostActive} rows={most} testId="ranking-most" />
        <Ranking title={o.leastActive} rows={least} testId="ranking-least" />
      </div>
      <p className="text-body-sm text-ink-muted">{o.rankingNote}</p>
      <section aria-labelledby="history-heading" className="space-y-2">
        <h3 id="history-heading" className="text-label font-semibold text-ink">
          {o.historyHeading}
        </h3>
        <DataTable
          columns={historyColumns}
          rows={history}
          getRowKey={(r) => r.month}
          getRowTestId={(r) => `history-${r.month}`}
          caption={o.historyCaption}
          captionHidden
          dense
          empty={<EmptyState title={o.historyEmpty} text={o.historyEmptyText} as="p" compact />}
        />
      </section>
    </section>
  );
}
