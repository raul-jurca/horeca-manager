import { LoadingRegion, Skeleton } from "@/components/ui";

/** The table label and the three request blocks (spec 014 AC 6). Shown on the first load only; the page then polls in place. */
export default function TableGuestLoading() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-5 pt-2 pb-12">
      <LoadingRegion what="your table" className="flex flex-col gap-4">
        <Skeleton.Block className="h-[52px] w-40" />
        {Array.from({ length: 3 }, (_, i) => (
          <div
            key={i}
            aria-hidden="true"
            className="space-y-4 rounded-card border border-line bg-surface px-5 py-5"
          >
            <Skeleton.Line text="heading" width={45} />
            <Skeleton.Block className="h-14 w-full" />
          </div>
        ))}
      </LoadingRegion>
    </main>
  );
}
