import type { TenantRole } from "@repo/shared";
import { canonicalPath } from "./tenant-host";

/**
 * Staff areas of a tenant and who may open them. Pure: no Next.js imports.
 *
 * Single source of truth for the role policy. `proxy.ts` uses it to answer
 * 307/403 before any page renders, and each area's layout passes the same
 * roles to `requireMember`, which stays the server-side authority.
 * `roles: null` means every member of the tenant.
 *
 * To protect a new top-level area (e.g. `/kds`), add it here AND guard its
 * layout and pages with `requireMember`.
 */
export const STAFF_AREAS = {
  manage: { roles: ["owner", "manager"] },
  pos: { roles: null },
} as const satisfies Record<string, { roles: readonly TenantRole[] | null }>;

export type StaffAreaName = keyof typeof STAFF_AREAS;

/** Roles for `requireMember(slug, roles)`: undefined means every member. */
export function areaRoles(name: StaffAreaName): readonly TenantRole[] | undefined {
  return STAFF_AREAS[name].roles ?? undefined;
}

function firstSegment(path: string): string {
  return canonicalPath(path).split("/")[1] ?? "";
}

/**
 * Staff area a tenant-relative path belongs to (`/manage`, `/pos/tables`), or
 * null for public paths. Next.js percent-decodes a path before matching a
 * route, so `/%6Danage` reaches `/manage`: both the raw and the decoded forms
 * (up to two rounds) are checked, and any hit counts.
 */
export function staffAreaOf(relPath: string): StaffAreaName | null {
  const candidates = new Set<string>([relPath]);
  let current = relPath;
  for (let i = 0; i < 2; i++) {
    try {
      const decoded = decodeURIComponent(current);
      if (decoded === current) break;
      candidates.add(decoded);
      current = decoded;
    } catch {
      break;
    }
  }
  for (const candidate of candidates) {
    const segment = firstSegment(candidate);
    // Fail closed: also `manage.segments`, `pos.rsc`, `manage;x` (prefetch/RSC variants).
    const name = /^[^.;]*/.exec(segment)?.[0] ?? "";
    if (Object.hasOwn(STAFF_AREAS, name)) return name as StaffAreaName;
  }
  return null;
}

/** May `role` open `area`? */
export function roleMayOpen(area: StaffAreaName, role: TenantRole): boolean {
  const roles: readonly TenantRole[] | null = STAFF_AREAS[area].roles;
  return roles === null || roles.includes(role);
}

/**
 * Login URL query value for "come back to this page": the tenant-relative path
 * plus its query string, RAW (not encoded). Encode exactly once when writing it
 * into a URL, e.g. `url.searchParams.set("next", next)`. Pre-encoding it here
 * and then letting a URL API encode again is what produced `login?next=%252Fmanage`.
 */
export function loginNextFor(relPath: string, search: string): string {
  const path = relPath.startsWith("/") ? relPath : `/${relPath}`;
  return `${path}${search}`;
}
