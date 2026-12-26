import { AdminHeaderSkeleton } from "@/components/admin/AdminHeaderSkeleton";
import { PlatformOverviewSkeleton } from "@/components/admin/usage/PlatformOverviewSkeleton";
import { TENANT_COLUMNS } from "@/components/admin/tenantColumns";
import { DataTableSkeleton, LoadingRegion, Skeleton } from "@/components/ui";

/**
 * `/admin`: the header bar, the title with its count and the New restaurant button, the search row and the
 * restaurants table. It sits in the `(list)` route group so that it wraps only this page: a `loading.tsx` at
 * `/admin` would also wrap `/admin/forgot-password`, a static page, and stream it behind a script.
 */
export default function AdminLoading() {
  return (
    <LoadingRegion what="the restaurants">
      <AdminHeaderSkeleton />
      <div className="mx-auto w-full max-w-5xl space-y-5 px-5 py-6 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <div className="w-40">
              <Skeleton.Line text="title" />
            </div>
            <div className="w-24">
              <Skeleton.Line text="body-sm" />
            </div>
          </div>
          <Skeleton.Block radius="pill" className="h-12 w-44" />
        </div>
        <PlatformOverviewSkeleton />
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1.5">
            <Skeleton.Line text="body-sm" width={40} />
            <Skeleton.Block radius="lg" className="h-[52px] w-full" />
          </div>
          <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-44">
            <Skeleton.Line text="body-sm" width={40} />
            <Skeleton.Block radius="lg" className="h-[52px] w-full" />
          </div>
          <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-44">
            <Skeleton.Line text="body-sm" width={40} />
            <Skeleton.Block radius="lg" className="h-[52px] w-full" />
          </div>
          <Skeleton.Block radius="pill" className="h-12 w-28" />
        </div>
        <DataTableSkeleton columns={TENANT_COLUMNS} rows={5} />
      </div>
    </LoadingRegion>
  );
}
