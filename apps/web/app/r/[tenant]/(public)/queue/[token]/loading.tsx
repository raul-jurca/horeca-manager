import { LoadingRegion, Skeleton } from "@/components/ui";

/**
 * The guest's live place in the queue: the title, the position ring, the wait and the card with party, time and
 * status. The page has no outer Suspense, so this is the one placeholder (spec 014 AC 6). The live page itself
 * polls and updates in place, with no skeleton, so this shows only on the first load.
 */
export default function QueueLiveLoading() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col px-5 pt-2 pb-12 sm:px-8">
      <LoadingRegion what="your place in the queue" className="flex flex-col items-center gap-5">
        <Skeleton.Block className="h-10 w-3/4" />
        <Skeleton.Circle size={224} />
        <div className="flex w-full flex-col items-center gap-2">
          <Skeleton.Block className="h-[52px] w-40" />
          <Skeleton.Line text="heading" width={35} />
        </div>
        <div
          aria-hidden="true"
          className="w-full divide-y divide-line rounded-card border border-line bg-surface px-5"
        >
          {Array.from({ length: 3 }, (_, i) => (
            <div
              key={i}
              className="flex flex-col gap-0.5 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <Skeleton.Line text="body-sm" width={25} />
              <Skeleton.Line width={45} />
            </div>
          ))}
        </div>
      </LoadingRegion>
    </main>
  );
}
