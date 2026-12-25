import { Card, LoadingRegion, Skeleton } from "@/components/ui";

const Field = () => (
  <div className="flex flex-col gap-1.5">
    <Skeleton.Line text="body-sm" width={35} />
    <Skeleton.Block radius="lg" className="h-[52px]" />
  </div>
);

/** `/manage/settings`: the title, then the profile, opening hours and money panels, each a form. */
export default function Loading() {
  return (
    <LoadingRegion what="settings" className="space-y-6">
      <div className="space-y-1">
        <Skeleton.Line text="title" width={25} className="min-w-32" />
        <Skeleton.Line width={55} />
      </div>
      <Card aria-hidden="true" className="space-y-4">
        <Skeleton.Line text="heading" width={20} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field />
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Skeleton.Line text="body-sm" width={25} />
            <Skeleton.Block radius="lg" className="h-[104px]" />
          </div>
          <Field />
          <Field />
        </div>
        <Skeleton.Block radius="pill" className="h-12 w-36" />
      </Card>
      <Card aria-hidden="true" className="space-y-4">
        <Skeleton.Line text="heading" width={25} />
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="grid gap-3 sm:grid-cols-[9rem_1fr]">
            <Skeleton.Line width={60} />
            <div className="space-y-3">
              <Skeleton.Block radius="lg" className="h-11 w-40" />
              <Skeleton.Block radius="pill" className="h-11 w-28" />
            </div>
          </div>
        ))}
        <Skeleton.Block radius="pill" className="h-12 w-44" />
      </Card>
      <Card aria-hidden="true" className="space-y-4">
        <Skeleton.Line text="heading" width={25} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field />
          <Field />
          <Field />
          <Field />
        </div>
        <Skeleton.Block radius="pill" className="h-12 w-36" />
      </Card>
    </LoadingRegion>
  );
}
