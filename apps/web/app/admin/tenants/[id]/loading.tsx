import { AdminHeaderSkeleton } from "@/components/admin/AdminHeaderSkeleton";
import { CardSkeleton, LoadingRegion, Skeleton } from "@/components/ui";

/** `/admin/tenants/[id]`: the header bar, the back link, the name with its badge, then the stacked section cards. */
export default function TenantLoading() {
  return (
    <LoadingRegion what="the restaurant">
      <AdminHeaderSkeleton />
      <div className="mx-auto w-full max-w-5xl space-y-6 px-5 py-6 sm:px-8">
        <div className="flex min-h-11 items-center">
          <div className="w-32">
            <Skeleton.Line text="body-sm" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-56">
            <Skeleton.Line text="title" />
          </div>
          <Skeleton.Block radius="sm" className="h-6 w-28" />
        </div>
        <Skeleton.Block radius="pill" className="h-14 w-72 max-w-full" />
        <CardSkeleton lines={3} />
        <CardSkeleton lines={4} />
        <CardSkeleton lines={4} />
        <CardSkeleton lines={4} />
        <CardSkeleton lines={5} />
        <CardSkeleton lines={7} />
        <CardSkeleton lines={4} />
        <CardSkeleton lines={3} />
      </div>
    </LoadingRegion>
  );
}
