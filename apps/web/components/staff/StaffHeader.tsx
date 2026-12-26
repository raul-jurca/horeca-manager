import Link from "next/link";
import type { ReactNode } from "react";
import type { Feature, TenantRole } from "@repo/shared";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import { signOut } from "@/app/r/[tenant]/login/actions";
import { featuresForPath, roleMayOpen, roleMayOpenPath } from "@/lib/domain/staff-areas";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import {
  Badge,
  BellIcon,
  CalendarIcon,
  ChefIcon,
  GridIcon,
  ListIcon,
  QueueIcon,
  ReceiptIcon,
  TopBar,
  UserIcon,
} from "@/components/ui";
import { InstallApp } from "@/components/pwa/InstallApp";
import { RequestsNavBadge } from "@/components/requests/RequestsLive";
import { requestsCopy } from "@/lib/copy/requests";
import type { QueueScope } from "@/lib/offline/types";
import { SignOutButton } from "./SignOutButton";
import { StaffNavLinks } from "./StaffNavLinks";

/**
 * Top bar for every staff screen (/pos, /manage).
 *
 * Server Component. Props:
 * - `tenantName`: restaurant display name.
 * - `tenantSlug`: tenant slug, sent as hidden `tenant` to the sign-out action.
 * - `displayName`: the member's display name (amendment 1), shown with the role. The chip links to
 *   "My account" (spec 010 AC 1).
 * - `role`: the user's role at this tenant, shown as a text badge.
 * - `offlineScope`: the tenant and user ids; sign-out asks before it deletes that user's unsent offline changes.
 * - `inManage`: the header is shown on a `/manage` page. Then no link out of `/manage` is prefetched: in a
 *   production build the proxy cannot tell a prefetch from a real navigation (Next.js strips the prefetch headers
 *   before it), so a prefetched `/pos` page would revoke the manage token (spec 006 AC 3).
 * - `features`: the plan's feature keys; a link shows only when the plan has the feature its
 *   route needs (`featuresForPath`, the same map the proxy uses). Convenience only: the
 *   proxy and `requireFeature` are the guards.
 *
 * Get them from `requireFeature(slug, need, roles)` (or `requireMember`):
 * `{ tenant, displayName, role, features }`.
 */
export async function StaffHeader({
  tenantName,
  tenantSlug,
  displayName,
  role,
  features,
  inManage = false,
  offlineScope,
}: {
  tenantName: string;
  tenantSlug: string;
  displayName: string;
  role: TenantRole;
  features: readonly Feature[];
  inManage?: boolean;
  /**
   * Whose unsent offline changes (spec 007) sign-out must delete, after a confirm. Without it, sign-out is the plain form.
   */
  offlineScope?: QueueScope;
}) {
  const candidates: {
    path: string;
    label: string;
    icon: ReactNode;
    show: boolean;
    badge?: ReactNode;
  }[] = [
    { path: "/pos", label: "POS", icon: <GridIcon />, show: true },
    { path: "/pos/orders", label: "Orders", icon: <ReceiptIcon />, show: true },
    { path: "/pos/kitchen", label: "Kitchen", icon: <ChefIcon />, show: true },
    { path: "/pos/bar", label: "Bar", icon: <ChefIcon />, show: true },
    // Shown only with the `reservations` feature (the filter below reads it from the route map).
    { path: "/pos/reservations", label: "Reservations", icon: <CalendarIcon />, show: true },
    // Shown only with the `queue` feature. Every role (owner, manager, host, waiter) may open it.
    { path: "/pos/queue", label: "Queue", icon: <QueueIcon />, show: true },
    // Shown only with the `guest_requests` feature, to owner, manager and waiter (the route map's role rule). The badge
    // counts the open items; it reads the page's `RequestsLive` context and shows nothing without one (/manage).
    {
      path: "/pos/requests",
      label: requestsCopy.nav,
      icon: <BellIcon />,
      show: true,
      badge: <RequestsNavBadge />,
    },
    { path: "/manage", label: "Manage", icon: <ListIcon />, show: roleMayOpen("manage", role) },
    // The Admin pages have their own navigation (`ManageShell`); the QR link is there, not here, on /manage.
    {
      path: "/manage/qr",
      label: "QR code",
      icon: <ReceiptIcon />,
      show: roleMayOpen("manage", role) && !inManage,
    },
  ].filter(
    (c) =>
      c.show &&
      // kitchen sees only its station links (`roleRoutes`), the same rule as the proxy
      roleMayOpenPath(c.path, role) &&
      featuresForPath(c.path).every((f) => features.includes(f)),
  );
  const items = await Promise.all(
    candidates.map(async (c) => ({
      href: await tenantHref(tenantSlug, c.path),
      label: c.label,
      icon: c.icon,
      badge: c.badge,
      // A link across the /manage boundary is never prefetched, in either direction (decision U16). The proxy
      // cannot tell a production prefetch from a navigation, and a prefetch must neither revoke nor slide the token.
      prefetch: inManage !== c.path.startsWith("/manage") ? false : undefined,
    })),
  );
  const accountHref = await tenantHref(tenantSlug, "/account");
  return (
    <TopBar
      title={tenantName}
      nav={<StaffNavLinks items={items} />}
      actions={
        <>
          <InstallApp />
          <Link
            href={accountHref}
            prefetch={inManage ? false : undefined}
            aria-label={ACCOUNT_COPY.links.accountOf(displayName)}
            className="flex min-h-11 items-center gap-2 rounded-pill px-2 text-body-sm text-ink-muted hover:bg-surface-sunken focus-ring"
          >
            <Badge tone="brand" icon={<UserIcon size={14} />}>
              {role}
            </Badge>
            <span className="max-w-[16rem] truncate">{displayName}</span>
          </Link>
          <SignOutButton action={signOut} tenantSlug={tenantSlug} scope={offlineScope} />
        </>
      }
    />
  );
}
