import { LoadingRegion, Skeleton } from "@/components/ui";

/**
 * The entrance screen while the queue loads: the called groups on the left, the next groups on the right.
 * The page has no Suspense of its own, so this is the one placeholder (spec 014 AC 6). A TV nobody touches
 * also has the 10 s "Try again" of `LoadingRegion`.
 */
export default function QueueScreenLoading() {
  return (
    <main>
      <LoadingRegion
        what="the queue"
        className="grid min-h-dvh grid-cols-1 landscape:grid-cols-[5fr_7fr]"
      >
        <div className="p-12">
          <Skeleton.Block radius="card" className="h-full min-h-64" />
        </div>
        <div className="space-y-4 p-12">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton.Block key={i} radius="card" className="h-20" />
          ))}
        </div>
      </LoadingRegion>
    </main>
  );
}
