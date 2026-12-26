import { Card, DataTableSkeleton, Skeleton } from "@/components/ui";
import { ADMIN_COPY } from "@/lib/copy/admin";

const rankingColumns = [
  { key: "name", header: ADMIN_COPY.overview.restaurant },
  { key: "activity", header: ADMIN_COPY.overview.activity, align: "end" as const },
];

const historyColumns = [
  { key: "month", header: ADMIN_COPY.overview.month },
  { key: "orders", header: ADMIN_COPY.overview.orders, align: "end" as const },
  { key: "revenue", header: ADMIN_COPY.overview.revenue, align: "end" as const },
];

/** The placeholder of `PlatformOverview`: the heading, eight figure cards, the revenue card, the two rankings and the history table. */
export function PlatformOverviewSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <div className="w-44">
          <Skeleton.Line text="heading" />
        </div>
        <div className="w-24">
          <Skeleton.Line text="body-sm" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Card key={i} variant="ticket">
            <Skeleton.Line text="body-sm" width={50} />
            <Skeleton.Line text="heading" width={30} className="mt-0.5 min-h-8" />
          </Card>
        ))}
      </div>
      <Card variant="ticket">
        <Skeleton.Line text="body-sm" width={20} />
        <Skeleton.Line text="body" width={35} className="mt-1" />
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="min-w-0 space-y-2">
            <Skeleton.Line text="label" width={30} />
            <DataTableSkeleton columns={rankingColumns} rows={5} dense />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <Skeleton.Line text="label" width={25} />
        <DataTableSkeleton columns={historyColumns} rows={3} dense />
      </div>
    </div>
  );
}
