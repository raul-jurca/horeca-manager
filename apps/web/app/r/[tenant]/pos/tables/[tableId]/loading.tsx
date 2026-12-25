import { CardSkeleton, LoadingRegion, Skeleton } from "@/components/ui";

/**
 * `/pos/tables/[tableId]`: the header row, then the menu tiles beside the order panel. The page has no
 * outer Suspense, so this is the one placeholder (spec 014 AC 6).
 */
export default function TableOrderLoading() {
  return (
    <LoadingRegion what="the order" className="flex flex-col gap-4">
      <div aria-hidden="true" className="flex flex-wrap items-center gap-3">
        <Skeleton.Block radius="pill" className="h-11 w-28" />
        <Skeleton.Line text="title" width={10} className="min-w-32" />
        <Skeleton.Block radius="pill" className="ml-auto h-6 w-20" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div aria-hidden="true" className="flex flex-col gap-3">
          <div className="flex gap-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton.Block key={i} radius="pill" className="h-11 w-24 shrink-0" />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {Array.from({ length: 9 }, (_, i) => (
              <Skeleton.Block key={i} radius="lg" className="h-24" />
            ))}
          </div>
        </div>
        <CardSkeleton lines={5} />
      </div>
    </LoadingRegion>
  );
}
