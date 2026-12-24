import { areaRoles } from "@/lib/domain/staff-areas";
import { requireFeature } from "@/lib/plans/require-feature";
import { Card, LockIcon } from "@/components/ui";

// The layout redirects signed-out visitors, so instant validation cannot render
// this segment (dev-only error). Opt this segment out; the layout is `false` too.
export const instant = false;

export default async function ManagePage({ params }: PageProps<"/r/[tenant]/manage">) {
  await requireFeature((await params).tenant, "menu_admin", areaRoles("manage"), {
    next: "/manage",
  });
  return (
    <Card as="section" className="flex flex-col items-start gap-3 sm:px-8 sm:py-8">
      <span
        aria-hidden="true"
        className="flex size-12 items-center justify-center rounded-pill bg-brand-soft text-brand-ink"
      >
        <LockIcon size={24} />
      </span>
      <h1 className="font-serif text-5xl leading-[1.06] tracking-tight text-ink">Admin area</h1>
      <p className="text-body text-ink-muted">Admin area — coming in phase 6.</p>
    </Card>
  );
}
