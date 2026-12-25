import { LoadingRegion, Skeleton } from "@/components/ui";

/** `/manage/qr`: the title and intro, the print card with the code, and the address with the download buttons. */
export default function Loading() {
  return (
    <LoadingRegion what="the QR code" className="space-y-6">
      <div className="space-y-1">
        <Skeleton.Line text="title" width={45} className="min-w-40" />
        <Skeleton.Line width={60} />
      </div>
      <div className="grid gap-8 md:grid-cols-[auto_1fr] md:items-start">
        <div className="mx-auto flex w-full max-w-sm flex-col items-center gap-4 rounded-card border border-line bg-surface p-6">
          <Skeleton.Block radius="sm" className="h-9 w-48" />
          <Skeleton.Block radius="md" className="size-72 max-w-full" />
          <Skeleton.Line text="heading" width={50} className="min-w-32" />
        </div>
        <div className="space-y-4">
          <div className="space-y-1">
            <Skeleton.Line text="body-sm" width={20} className="min-w-24" />
            <Skeleton.Line width={80} />
          </div>
          <div className="flex flex-wrap gap-3">
            <Skeleton.Block radius="pill" className="h-12 w-36" />
            <Skeleton.Block radius="pill" className="h-12 w-36" />
            <Skeleton.Block radius="pill" className="h-12 w-28" />
          </div>
        </div>
      </div>
    </LoadingRegion>
  );
}
