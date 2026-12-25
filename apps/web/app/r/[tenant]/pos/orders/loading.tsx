import { ListRowsSkeleton, LoadingRegion, Skeleton } from "@/components/ui";

/**
 * `/pos/orders`: the title with the tabs, the count line, the search field, the filter chips and the
 * rows. The page has no outer Suspense, so this is the one placeholder (spec 014 AC 6).
 */
export default function OrdersLoading() {
  return (
    <LoadingRegion what="orders" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton.Line text="title" width={10} className="mr-2 min-w-20" />
        <Skeleton.Block radius="pill" className="h-[54px] w-56" />
      </div>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Skeleton.Line width={30} className="min-w-48" />
          <Skeleton.Block radius="pill" className="ml-auto h-6 w-20" />
        </div>
        <Skeleton.Block radius="lg" className="h-12 w-full" />
        <div className="flex gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton.Block key={i} radius="pill" className="h-11 w-24 shrink-0" />
          ))}
        </div>
        <ListRowsSkeleton rows={6} />
      </div>
    </LoadingRegion>
  );
}
