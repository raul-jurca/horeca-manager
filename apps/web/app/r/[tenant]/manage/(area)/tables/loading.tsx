import { Card, LoadingRegion, Skeleton } from "@/components/ui";

/** `/manage/tables`: the header with "New area", the area chips, and the canvas beside the side panel. */
export default function Loading() {
  return (
    <LoadingRegion what="the floor plan" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Skeleton.Line text="title" width={100} className="min-w-32" />
          <Skeleton.Line width={100} className="min-w-48" />
        </div>
        <Skeleton.Block radius="pill" className="h-12 w-32" />
      </div>
      <Card aria-hidden="true" className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton.Block key={i} radius="pill" className="h-11 w-32" />
          ))}
        </div>
        <Skeleton.Block radius="lg" className="h-[68px]" />
      </Card>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start">
        <Card aria-hidden="true" className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Skeleton.Line text="heading" width={25} className="min-w-24" />
            <div className="flex gap-2">
              <Skeleton.Block radius="pill" className="h-11 w-28" />
              <Skeleton.Block radius="pill" className="h-11 w-20" />
            </div>
          </div>
          <Skeleton.Block radius="lg" className="h-96" />
        </Card>
        <Card aria-hidden="true" className="min-w-0 space-y-3">
          <Skeleton.Line text="heading" width={50} />
          <Skeleton.Line width={80} />
        </Card>
      </div>
    </LoadingRegion>
  );
}
