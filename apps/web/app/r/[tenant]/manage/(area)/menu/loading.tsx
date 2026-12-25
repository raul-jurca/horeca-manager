import { Card, LoadingRegion, Skeleton } from "@/components/ui";

/** `/manage/menu` (and its public-page tab): the header with its tabs, the category chips and the item rows. */
export default function Loading() {
  return (
    <LoadingRegion what="the menu" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Skeleton.Line text="title" width={100} className="min-w-32" />
          <Skeleton.Line width={100} className="min-w-24" />
        </div>
        <Skeleton.Block radius="pill" className="h-[54px] w-56" />
        <Skeleton.Block radius="pill" className="h-12 w-32" />
      </div>
      <Card aria-hidden="true" className="space-y-4">
        <Skeleton.Line text="heading" width={25} />
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton.Block key={i} radius="pill" className="h-11 w-28" />
          ))}
        </div>
      </Card>
      <Card aria-hidden="true" className="space-y-4">
        <Skeleton.Line text="heading" width={20} />
        <Skeleton.Block radius="lg" className="h-[52px] max-w-sm" />
        <div className="divide-y divide-line">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-0 flex-1 basis-48 space-y-1">
                <Skeleton.Line width={50} />
                <Skeleton.Line text="body-sm" width={70} />
              </div>
              <Skeleton.Line width={10} className="min-w-16" />
              <Skeleton.Block radius="pill" className="h-11 w-24" />
            </div>
          ))}
        </div>
      </Card>
    </LoadingRegion>
  );
}
