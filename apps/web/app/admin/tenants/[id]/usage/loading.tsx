import { AdminHeaderSkeleton } from "@/components/admin/AdminHeaderSkeleton";
import { CardSkeleton, LoadingRegion, Skeleton } from "@/components/ui";

/** `/admin/tenants/[id]/usage`: the header bar, the back link, the title, the period switch, then the usage card. */
export default function UsageLoading() {
  return (
    <LoadingRegion what="the usage">
      <AdminHeaderSkeleton />
      <div className="mx-auto w-full max-w-5xl space-y-6 px-5 py-6 sm:px-8">
        <div className="flex min-h-11 items-center">
          <div className="w-40">
            <Skeleton.Line text="body-sm" />
          </div>
        </div>
        <div className="w-72 max-w-full">
          <Skeleton.Line text="title" />
        </div>
        <Skeleton.Block radius="pill" className="h-[54px] w-72 max-w-full" />
        <CardSkeleton lines={9} />
      </div>
    </LoadingRegion>
  );
}
