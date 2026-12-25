import type { ReactNode } from "react";
import type { Feature } from "@repo/shared";
import { manageClose } from "@/app/r/[tenant]/manage/actions";
import { MANAGE_COPY } from "@/lib/copy/manage";
import { manageNavFor } from "@/lib/domain/manage-nav";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { Button, Card, LockIcon } from "@/components/ui";
import { ManageNav } from "./ManageNav";
import { MANAGE_NAV_ICONS } from "./manage-icons";

/**
 * Frame of every unlocked `/manage` page: the Admin navigation, the session note and "Close now"
 * (spec 006 AC 3). Server Component. `features` filter the links (`manageNavFor`); the page guards decide.
 */
export async function ManageShell({
  tenantSlug,
  features,
  children,
}: {
  tenantSlug: string;
  features: readonly Feature[];
  children: ReactNode;
}) {
  const items = await Promise.all(
    manageNavFor(features).map(async (e) => ({
      href: await tenantHref(tenantSlug, e.path),
      label: MANAGE_COPY.shell.nav[e.key],
      icon: MANAGE_NAV_ICONS[e.key],
      note: e.leavesAdmin ? MANAGE_COPY.shell.leavesAdminNote : undefined,
      prefetch: e.leavesAdmin ? false : undefined,
    })),
  );
  const copy = MANAGE_COPY.shell;
  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_1fr] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-8">
      <div className="min-w-0 lg:col-start-1 lg:row-start-1">
        <ManageNav items={items} label={copy.navLabel} />
      </div>
      <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">{children}</div>
      {/* After the page on a phone (the content comes first), under the navigation from `lg`. */}
      <Card variant="inset" className="space-y-3 lg:col-start-1 lg:row-start-2">
        <p className="flex items-center gap-2 text-body font-semibold text-ink">
          <LockIcon size={16} aria-hidden="true" />
          {copy.sessionTitle}
        </p>
        <p className="text-body-sm text-ink-muted">{copy.sessionNote}</p>
        <form action={manageClose}>
          <input type="hidden" name="tenant" value={tenantSlug} />
          <Button type="submit" variant="outline" size="sm">
            {copy.closeNow}
          </Button>
        </form>
      </Card>
    </div>
  );
}
