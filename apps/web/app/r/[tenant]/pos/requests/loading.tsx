import { ListRowsSkeleton, LoadingRegion, Skeleton, CardSkeleton } from "@/components/ui";

/** `/pos/requests`: the title row with its counts, the list of rows and the "Recently resolved" column from `lg`. */
export default function RequestsLoading() {
  return (
    <LoadingRegion what="the requests" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton.Line text="title" width={10} className="mr-2 min-w-32" />
        <Skeleton.Block radius="pill" className="h-11 w-24" />
        <Skeleton.Block radius="pill" className="h-11 w-36" />
        <Skeleton.Block radius="pill" className="ml-auto h-11 w-44" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <ListRowsSkeleton variant="cards" rows={3} />
        <CardSkeleton className="h-fit" lines={6} />
      </div>
    </LoadingRegion>
  );
}
