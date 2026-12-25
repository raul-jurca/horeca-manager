import { CardSkeleton, ListRowsSkeleton, LoadingRegion, Skeleton } from "@/components/ui";

/**
 * `/pos/reservations`: the title with the day picker, the requests, the day's bookings and the message
 * list, with the details panel beside them from `lg`. The page has no outer Suspense, so this is the one
 * placeholder (spec 014 AC 6).
 */
export default function ReservationsLoading() {
  return (
    <LoadingRegion what="the reservations" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton.Line text="title" width={10} className="mr-2 min-w-32" />
        <Skeleton.Block radius="pill" className="h-12 w-56" />
        <Skeleton.Block radius="pill" className="ml-auto h-12 w-36" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-col gap-3">
            <Skeleton.Line text="heading" width={25} className="min-w-32" />
            <div className="grid gap-3 md:grid-cols-2">
              <CardSkeleton variant="panel" lines={2} />
              <CardSkeleton variant="panel" lines={2} />
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <Skeleton.Line text="heading" width={25} className="min-w-32" />
            <ListRowsSkeleton rows={5} />
          </div>
        </div>
        <CardSkeleton className="hidden lg:block" lines={4} />
      </div>
    </LoadingRegion>
  );
}
