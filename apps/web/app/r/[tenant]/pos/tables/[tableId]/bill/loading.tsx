import { CardSkeleton, DataTableSkeleton, LoadingRegion, Skeleton } from "@/components/ui";
import { BILL_COPY } from "@/lib/copy/pos";

/**
 * `/pos/tables/[tableId]/bill`: the header row, the lines and payments tables, and the summary beside
 * them. The page has no outer Suspense, so this is the one placeholder (spec 014 AC 6).
 */
export default function BillLoading() {
  return (
    <LoadingRegion what="the bill" className="flex flex-col gap-4">
      <div aria-hidden="true" className="flex flex-wrap items-center gap-3">
        <Skeleton.Block radius="pill" className="h-11 w-36" />
        <Skeleton.Line text="title" width={30} className="min-w-48" />
        <Skeleton.Block radius="pill" className="ml-auto h-6 w-20" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Skeleton.Line text="heading" width={20} className="min-w-20" />
            <DataTableSkeleton
              rows={3}
              columns={[
                { key: "item", header: BILL_COPY.linesColumns.item },
                { key: "price", header: BILL_COPY.linesColumns.price, align: "end" },
              ]}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton.Line text="heading" width={20} className="min-w-20" />
            <DataTableSkeleton
              rows={2}
              columns={[
                { key: "payment", header: BILL_COPY.paymentsColumns.payment },
                { key: "amount", header: BILL_COPY.paymentsColumns.amount, align: "end" },
                {
                  key: "actions",
                  header: BILL_COPY.paymentsColumns.actions,
                  headerHidden: true,
                  align: "end",
                },
              ]}
            />
          </div>
        </div>
        <CardSkeleton lines={4} />
      </div>
    </LoadingRegion>
  );
}
