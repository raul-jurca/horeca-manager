import { Card, LoadingRegion, Skeleton, StatBlockSkeleton } from "@/components/ui";

/** `/manage` (the dashboard): the title and the period tabs, the stepper and "Up to", the tables card, one stats block. */
export default function Loading() {
  return (
    <LoadingRegion what="the dashboard" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <Skeleton.Block radius="sm" className="h-10 w-48" />
        <Skeleton.Block radius="pill" className="h-[54px] w-64" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton.Block radius="pill" className="h-11 w-72 max-w-full" />
        <Skeleton.Line text="body-sm" width={20} className="min-w-32" />
      </div>
      <Card
        variant="inset"
        aria-hidden="true"
        className="flex items-baseline justify-between gap-2"
      >
        <Skeleton.Line width={30} />
        <Skeleton.Line text="heading" width={10} className="min-w-16" />
      </Card>
      <StatBlockSkeleton />
    </LoadingRegion>
  );
}
