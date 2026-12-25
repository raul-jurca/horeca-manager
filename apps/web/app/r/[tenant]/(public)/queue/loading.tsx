import { LoadingRegion, Skeleton } from "@/components/ui";
import { FieldSkeleton } from "@/components/public/FieldSkeleton";

/**
 * `/queue`, the join page: the back link and title, the estimate card, the party size and the details. The page
 * has no outer Suspense, so this is the one placeholder (spec 014 AC 6).
 */
export default function QueueJoinLoading() {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-5 pt-2 pb-12 sm:px-8">
      <LoadingRegion what="the queue" className="space-y-5">
        <div className="flex min-h-11 items-center">
          <Skeleton.Block radius="sm" className="h-5 w-48" />
        </div>
        <Skeleton.Block className="h-[46px] w-3/4" />
        <div
          aria-hidden="true"
          className="space-y-1 rounded-card border border-line bg-surface px-5 py-4"
        >
          <Skeleton.Line text="body-sm" width={40} />
          <Skeleton.Block className="my-1 h-12 w-1/2" />
          <Skeleton.Line width={35} />
        </div>
        <div className="flex min-h-14 items-center justify-between gap-4">
          <Skeleton.Line width={30} />
          <Skeleton.Block radius="pill" className="h-14 w-36" />
        </div>
        <FieldSkeleton />
        <FieldSkeleton label={35} />
        <Skeleton.Block radius="lg" className="h-[58px] w-full" />
      </LoadingRegion>
    </main>
  );
}
