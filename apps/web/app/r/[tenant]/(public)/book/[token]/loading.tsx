import { LoadingRegion, Skeleton } from "@/components/ui";

/**
 * The private booking link: the status icon, the title and text, the card with where, when, party and name, and
 * the buttons. The page has no outer Suspense, so this is the one placeholder (spec 014 AC 6).
 */
export default function BookingLinkLoading() {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-5 pt-6 pb-10 sm:px-8">
      <LoadingRegion what="your booking" className="flex flex-col gap-5">
        <Skeleton.Circle size={72} />
        <div className="space-y-2">
          <Skeleton.Block className="h-11 w-3/4" />
          <Skeleton.Block radius="sm" className="h-[26px] w-11/12" />
        </div>
        <div
          aria-hidden="true"
          className="divide-y divide-line rounded-card border border-line bg-surface px-5 py-1"
        >
          {Array.from({ length: 4 }, (_, i) => (
            <div
              key={i}
              className="flex flex-col gap-0.5 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <Skeleton.Line text="body-sm" width={25} />
              <Skeleton.Line width={55} />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <Skeleton.Block radius="lg" className="h-[58px] w-full" />
          <Skeleton.Block radius="lg" className="h-[58px] w-full" />
        </div>
      </LoadingRegion>
    </main>
  );
}
