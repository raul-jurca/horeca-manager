import { CardSkeleton, LoadingRegion, Skeleton } from "@/components/ui";

/** The fallback of any `/manage` page without a `loading.tsx` of its own: a title, an intro line and two panels. */
export default function Loading() {
  return (
    <LoadingRegion what="the page" className="space-y-6">
      <div className="space-y-1">
        <Skeleton.Line text="title" width={30} />
        <Skeleton.Line width={55} />
      </div>
      <CardSkeleton />
      <CardSkeleton />
    </LoadingRegion>
  );
}
