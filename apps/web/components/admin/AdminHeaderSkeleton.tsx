import { Skeleton } from "@/components/ui";

/** The placeholder of `AdminHeader`: the same bar and the same 44 px controls, so the page below does not jump. */
export function AdminHeaderSkeleton() {
  return (
    <div aria-hidden="true" className="border-b border-line bg-surface">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8">
        <div className="flex min-h-11 items-center">
          <div className="w-36">
            <Skeleton.Line />
          </div>
        </div>
        <Skeleton.Block radius="pill" className="h-11 w-24" />
      </div>
    </div>
  );
}
