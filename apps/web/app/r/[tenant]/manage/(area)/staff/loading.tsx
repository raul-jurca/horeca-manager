import { Card, ListRowsSkeleton, LoadingRegion, Skeleton } from "@/components/ui";

/** `/manage/staff`: the title, the seats panel, the invite form, then the team and the invitations as cards. */
export default function StaffLoading() {
  return (
    <LoadingRegion what="the team" className="space-y-6">
      <div className="space-y-1">
        <Skeleton.Line text="title" width={20} className="min-w-32" />
        <Skeleton.Line width={55} />
      </div>
      <Card aria-hidden="true" className="space-y-1">
        <Skeleton.Line text="heading" width={30} />
        <Skeleton.Line text="body-sm" width={60} />
      </Card>
      <Card aria-hidden="true" className="space-y-4">
        <Skeleton.Line text="heading" width={25} />
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <Skeleton.Block radius="lg" className="h-[76px]" />
          <Skeleton.Block radius="lg" className="h-[76px] sm:w-40" />
          <Skeleton.Block radius="pill" className="h-12 sm:w-44" />
        </div>
      </Card>
      <section className="space-y-3">
        <Skeleton.Line text="heading" width={15} className="min-w-20" />
        <ListRowsSkeleton variant="cards" rows={3} />
      </section>
      <section className="space-y-3">
        <Skeleton.Line text="heading" width={25} className="min-w-28" />
        <ListRowsSkeleton variant="cards" rows={1} />
      </section>
    </LoadingRegion>
  );
}
