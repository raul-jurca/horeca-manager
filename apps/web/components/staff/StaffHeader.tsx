import type { TenantRole } from "@repo/shared";
import { signOut } from "@/app/r/[tenant]/login/actions";
import { roleMayOpen } from "@/lib/domain/staff-areas";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import {
  Badge,
  Button,
  ChefIcon,
  GridIcon,
  ListIcon,
  ReceiptIcon,
  TopBar,
  UserIcon,
} from "@/components/ui";
import { StaffNavLinks } from "./StaffNavLinks";

/**
 * Top bar for every staff screen (/pos, /manage).
 *
 * Server Component. Props:
 * - `tenantName`: restaurant display name.
 * - `tenantSlug`: tenant slug, sent as hidden `tenant` to the sign-out action.
 * - `displayName`: the member's display name (amendment 1), shown with the role.
 * - `role`: the user's role at this tenant, shown as a text badge.
 *
 * Get all four from `requireMember(slug, roles)`:
 * `{ tenant, displayName, role }` -> `tenant.name`, `tenant.slug`, `displayName`, `role`.
 */
export async function StaffHeader({
  tenantName,
  tenantSlug,
  displayName,
  role,
}: {
  tenantName: string;
  tenantSlug: string;
  displayName: string;
  role: TenantRole;
}) {
  const items = [
    { href: await tenantHref(tenantSlug, "/pos"), label: "POS", icon: <GridIcon /> },
    { href: await tenantHref(tenantSlug, "/pos/kitchen"), label: "Kitchen", icon: <ChefIcon /> },
    { href: await tenantHref(tenantSlug, "/pos/bar"), label: "Bar", icon: <ChefIcon /> },
  ];
  if (roleMayOpen("manage", role)) {
    items.push({
      href: await tenantHref(tenantSlug, "/manage"),
      label: "Manage",
      icon: <ListIcon />,
    });
    items.push({
      href: await tenantHref(tenantSlug, "/manage/qr"),
      label: "QR code",
      icon: <ReceiptIcon />,
    });
  }
  return (
    <TopBar
      title={tenantName}
      nav={<StaffNavLinks items={items} />}
      actions={
        <>
          <p className="flex min-h-11 items-center gap-2 text-body-sm text-ink-muted">
            <Badge tone="brand" icon={<UserIcon size={14} />}>
              {role}
            </Badge>
            <span className="max-w-[16rem] truncate">{displayName}</span>
          </p>
          <form action={signOut}>
            <input type="hidden" name="tenant" value={tenantSlug} />
            <Button type="submit" variant="outline" size="sm">
              Sign out
            </Button>
          </form>
        </>
      }
    />
  );
}
