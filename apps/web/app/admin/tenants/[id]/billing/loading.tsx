import { AdminHeaderSkeleton } from "@/components/admin/AdminHeaderSkeleton";
import { CardSkeleton, LoadingRegion, Skeleton } from "@/components/ui";

/** `/admin/tenants/[id]/billing`: the header bar, back link, name, the tab row, then the billing and edit cards. */
export default function TenantBillingLoading() {
  return (
    <LoadingRegion what="the billing">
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
        <CardSkeleton lines={6} />
        <CardSkeleton lines={5} />
      </div>
    </LoadingRegion>
  );
}
