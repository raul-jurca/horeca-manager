import { CardSkeleton, ListRowsSkeleton, LoadingRegion, Skeleton } from "@/components/ui";

/**
 * `/pos/queue`: the title row, the list of groups and the walk-in form beside it from `lg`. The page has
 * no outer Suspense, so this is the one placeholder (spec 014 AC 6).
 */
export default function QueueLoading() {
  return (
    <LoadingRegion what="the queue" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton.Line text="title" width={10} className="mr-2 min-w-24" />
        <Skeleton.Line width={25} className="min-w-48" />
        <Skeleton.Block radius="pill" className="ml-auto h-11 w-32" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <ListRowsSkeleton variant="cards" rows={4} />
        <CardSkeleton className="h-fit" lines={6} />
      </div>
    </LoadingRegion>
  );
}
