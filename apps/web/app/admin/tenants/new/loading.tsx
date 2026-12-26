import { AdminHeaderSkeleton } from "@/components/admin/AdminHeaderSkeleton";
import { FieldSkeleton } from "@/components/public/FieldSkeleton";
import { Card, LoadingRegion, Skeleton } from "@/components/ui";

/** `/admin/tenants/new`: the header bar, the back link, the title and intro, then the form's fields in a card. */
export default function NewTenantLoading() {
  return (
    <LoadingRegion what="the form">
      <AdminHeaderSkeleton />
      <div className="mx-auto w-full max-w-2xl space-y-5 px-5 py-6 sm:px-8">
        <div className="flex min-h-11 items-center">
          <div className="w-32">
            <Skeleton.Line text="body-sm" />
          </div>
        </div>
        <div className="space-y-2">
          <Skeleton.Line text="title" width={40} />
          <Skeleton.Line width={90} />
        </div>
        <Card aria-hidden="true" className="space-y-5">
          {[25, 20, 25, 20, 15].map((label, i) => (
            <FieldSkeleton key={i} label={label} />
          ))}
          <div className="flex flex-wrap gap-3">
            <Skeleton.Block radius="pill" className="h-12 w-40" />
            <Skeleton.Block radius="pill" className="h-12 w-24" />
          </div>
        </Card>
      </div>
    </LoadingRegion>
  );
}
