import { Skeleton } from "@/components/ui";

/** The placeholder of an `Input` or `Select`: its label line and its 52 px field. */
export function FieldSkeleton({ label = 20 }: { label?: number }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Skeleton.Line text="body-sm" width={label} />
      <Skeleton.Block radius="lg" className="h-[52px] w-full" />
    </div>
  );
}
