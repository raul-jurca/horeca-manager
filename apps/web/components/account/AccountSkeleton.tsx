import { Card, LoadingRegion, Skeleton } from "@/components/ui";
import { FieldSkeleton } from "@/components/public/FieldSkeleton";

/** A card of `fields` labelled fields and a button, like `AccountView`'s sections. */
function SectionSkeleton({ fields }: { fields: number }) {
  return (
    <Card aria-hidden="true" className="space-y-4">
      <Skeleton.Line text="heading" width={20} />
      {Array.from({ length: fields }, (_, i) => (
        <FieldSkeleton key={i} label={30} />
      ))}
      <Skeleton.Block radius="pill" className="h-12 w-40" />
    </Card>
  );
}

/**
 * The placeholder of "My account" (`AccountView`): the title, then the profile, password and theme sections. The
 * restaurant page and the admin page both show it, so it takes no props.
 */
export function AccountSkeleton() {
  return (
    <LoadingRegion what="your account" className="space-y-5">
      <Skeleton.Line text="title" width={30} className="min-w-32" />
      <SectionSkeleton fields={2} />
      <SectionSkeleton fields={3} />
      <Card aria-hidden="true" className="space-y-4">
        <Skeleton.Line text="heading" width={20} />
        <div className="grid gap-2 sm:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton.Block key={i} radius="lg" className="h-14" />
          ))}
        </div>
        <Skeleton.Block radius="pill" className="h-12 w-40" />
      </Card>
    </LoadingRegion>
  );
}
