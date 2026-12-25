import { Card, ListRowsSkeleton, LoadingRegion, Skeleton } from "@/components/ui";

/** `/manage/activity`: the title and intro, the filter form, a day heading and the list of entries. */
export default function ActivityLoading() {
  return (
    <LoadingRegion what="the activity" className="space-y-4">
      <div className="space-y-2">
        <Skeleton.Block radius="sm" className="h-10 w-48" />
        <Skeleton.Line width={60} />
      </div>
      <Card aria-hidden="true" className="space-y-4 p-4">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <Skeleton.Line text="body-sm" width={30} />
              <Skeleton.Block radius="lg" className="h-[52px]" />
            </div>
          ))}
        </div>
        <div className="space-y-2">
          <Skeleton.Line text="body-sm" width={20} className="min-w-24" />
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {Array.from({ length: 7 }, (_, i) => (
              <Skeleton.Block key={i} radius="md" className="h-11 w-24" />
            ))}
          </div>
        </div>
        <Skeleton.Block className="h-12 w-40" radius="pill" />
      </Card>
      <div>
        <Skeleton.Line text="heading" width={25} className="mb-2" />
        <ListRowsSkeleton rows={6} />
      </div>
    </LoadingRegion>
  );
}
