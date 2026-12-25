import { LoadingRegion, Skeleton } from "@/components/ui";
import { TimeGridSkeleton } from "@/components/reservations/TimeGrid";
import { FieldSkeleton } from "@/components/public/FieldSkeleton";

/**
 * `/book`: the back link and title, then the form in its order: party size, the day chips, the times, the guest's
 * details and the Book button. The page has no outer Suspense, so this is the one placeholder (spec 014 AC 6); the
 * form's own time grid shows the same `TimeGridSkeleton` while a day loads.
 */
export default function BookLoading() {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-5 pt-2 pb-12 sm:px-8">
      <LoadingRegion what="the booking page" className="space-y-5">
        <div className="flex min-h-11 items-center">
          <Skeleton.Block radius="sm" className="h-5 w-48" />
        </div>
        <Skeleton.Block className="h-[46px] w-3/4" />
        <div className="flex min-h-14 items-center justify-between gap-4">
          <Skeleton.Line width={30} />
          <Skeleton.Block radius="pill" className="h-14 w-36" />
        </div>
        <div className="space-y-2">
          <Skeleton.Line text="body-sm" width={10} />
          <div className="flex gap-2 overflow-hidden">
            {Array.from({ length: 7 }, (_, i) => (
              <Skeleton.Block key={i} radius="lg" className="h-16 w-16 shrink-0" />
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <Skeleton.Line text="body-sm" width={10} />
          <TimeGridSkeleton />
        </div>
        <div className="space-y-4">
          <Skeleton.Line text="heading" width={35} />
          <FieldSkeleton />
          <FieldSkeleton />
          <Skeleton.Block radius="lg" className="h-[58px] w-full" />
        </div>
      </LoadingRegion>
    </main>
  );
}
