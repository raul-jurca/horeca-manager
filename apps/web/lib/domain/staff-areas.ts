import { TENANT_ROLES, type Feature, type TenantRole } from "@repo/shared";
import { canonicalPath } from "./tenant-host";

/**
 * Staff areas of a tenant and who may open them. Pure: no Next.js imports.
 *
 * Single source of truth for the role policy. `proxy.ts` uses it to answer
 * 307/403 before any page renders, and each area's layout passes the same
 * roles to `requireMember`, which stays the server-side authority.
 * `roles: null` means every member of the tenant. `feature: null` means no plan feature is needed.
 *
 * `feature` is the plan feature the area needs (spec 013); `routes` overrides it per
 * first sub-segment (`/pos/kitchen` needs `kds`, not `pos`). The proxy and
 * `requireFeature` both read it.
 *
 * `roleDenied` is the opposite, for a role that may open everything in an area but a few routes (host: not
 * `/pos/requests`). It is a 403 for the same reasons, and `roleRoutes` still applies on top of it.
 *
 * `roleRoutes` narrows a role inside an area that is open to it: a role listed there may open only the
 * named first sub-segments of the area (kitchen: `/pos/kitchen` and `/pos/bar`, nothing else under `/pos`;
 * the area root `/pos` redirects it to its first route). Everything else is a 403. `areaRoles(name, sub)` is the
 * same rule for the server-side guards.
 *
 * To protect a new top-level area (e.g. `/kds`), add it here AND guard its
 * layout and pages with `requireFeature`.
 */
export const STAFF_AREAS = {
  // `routes`: first sub-segment -> feature, replacing the area's own `feature` for that route.
  // `/manage/qr` is listed although it equals the default, so the map names every gated route.
  manage: {
    roles: ["owner", "manager"],
    feature: "menu_admin",
    // `table-codes`: the print view and the downloads of the table codes (spec 008 AC 4), a plan feature of their own.
    routes: {
      qr: "menu_admin",
      tables: "tables_admin",
      activity: "pos",
      "table-codes": "guest_requests",
    },
  },
  pos: {
    roles: null,
    feature: "pos",
    routes: {
      kitchen: "kds",
      bar: "kds",
      reservations: "reservations",
      queue: "queue",
      requests: "guest_requests",
    },
    // Spec 006 AC 28: the kitchen role opens the two station displays only (plus /account, its own area).
    roleRoutes: { kitchen: ["kitchen", "bar"] },
    // Spec 008 AC 17, 27: the "To resolve" inbox is for owner, manager and waiter. The host opens every other /pos route.
    roleDenied: { host: ["requests"] },
  },
  // "My account" (spec 010 AC 1): every member, on every plan, so no feature.
  account: { roles: null, feature: null, routes: {} },
} as const satisfies Record<
  string,
  {
    roles: readonly TenantRole[] | null;
    feature: Feature | null;
    routes: Readonly<Record<string, Feature>>;
    roleRoutes?: Readonly<Partial<Record<TenantRole, readonly string[]>>>;
    roleDenied?: Readonly<Partial<Record<TenantRole, readonly string[]>>>;
  }
>;
type AreaConfig = {
  roles: readonly TenantRole[] | null;
  roleRoutes?: Readonly<Partial<Record<TenantRole, readonly string[]>>>;
  roleDenied?: Readonly<Partial<Record<TenantRole, readonly string[]>>>;
};

export type StaffAreaName = keyof typeof STAFF_AREAS;

/**
 * Roles for `requireMember(slug, roles)`: undefined means every member. With `sub` (the first segment under the
 * area, "" for the area root) the roles that `roleRoutes` keeps out of that route are removed, so a page guards
 * itself with the same rule as the proxy: `areaRoles("pos", "tables")` is every `/pos` role but kitchen.
 */
export function areaRoles(name: StaffAreaName, sub?: string): readonly TenantRole[] | undefined {
  const config: AreaConfig = STAFF_AREAS[name];
  if (sub === undefined) return config.roles ?? undefined;
  const base = config.roles ?? TENANT_ROLES;
  const narrowed = base.filter((r) => roleMayOpenRoute(name, r, sub));
  return config.roles === null && narrowed.length === TENANT_ROLES.length ? undefined : narrowed;
}

/** May `role` open the route `sub` (first segment under the area; "" is the root) of `area`? Role-narrowing only (`roleRoutes`, `roleDenied`). */
function roleMayOpenRoute(area: StaffAreaName, role: TenantRole, sub: string): boolean {
  const config = STAFF_AREAS[area] as AreaConfig;
  if (config.roleDenied?.[role]?.includes(sub)) return false;
  const allowed = config.roleRoutes?.[role];
  return allowed === undefined || allowed.includes(sub);
}

export function pathCandidates(relPath: string): string[] {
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
  return [...candidates];
}

/** A segment without `.rsc` / `.segments` / `;x` suffixes (prefetch and RSC variants): fail closed. */
export function bareSegment(segment: string): string {
  return /^[^.;]*/.exec(segment)?.[0] ?? "";
}

/**
 * The path as segments, in two readings, because Next.js and `canonicalPath` can disagree on
 * dot segments hidden behind an encoded slash: `/pos/kitchen/..%2F..%2Fpos` is, for Next, a
 * segment `../../pos` under `/pos/kitchen`, but `canonicalPath` resolves it to `/pos`.
 * - resolved: `..` and `.` collapsed (what a browser or proxy would send);
 * - literal: only empty and `.` segments dropped, `..` kept as text.
 * Both readings are checked and any hit counts, so neither can hide a staff route.
 */
export function segmentViews(candidate: string): string[][] {
  const keep = (s: string) => s !== "";
  const resolved = canonicalPath(candidate).split("/").filter(keep);
  const literal = candidate
    .replace(/\\/g, "/")
    .split("/")
    .filter((s) => keep(s) && s !== ".");
  return [resolved, literal];
}

function areaOfSegments(segments: readonly string[]): StaffAreaName | null {
  const name = bareSegment(segments[0] ?? "");
  return Object.hasOwn(STAFF_AREAS, name) ? (name as StaffAreaName) : null;
}

/** Every (area, segments) hit over all decoded forms and both readings. */
function hits(relPath: string): { area: StaffAreaName; segments: string[] }[] {
  const out: { area: StaffAreaName; segments: string[] }[] = [];
  for (const candidate of pathCandidates(relPath)) {
    for (const segments of segmentViews(candidate)) {
      const area = areaOfSegments(segments);
      if (area) out.push({ area, segments });
    }
  }
  return out;
}

/**
 * Staff area a tenant-relative path belongs to (`/manage`, `/pos/tables`), or
 * null for public paths. Next.js percent-decodes a path before matching a
 * route, so `/%6Danage` reaches `/manage`: both the raw and the decoded forms
 * (up to two rounds) are checked, and any hit counts. When readings disagree
 * the area with a role restriction wins, so the stricter role check applies.
 */
export function staffAreaOf(relPath: string): StaffAreaName | null {
  const found = hits(relPath).map((h) => h.area);
  return found.find((a) => STAFF_AREAS[a].roles !== null) ?? found[0] ?? null;
}

/**
 * Plan features a tenant-relative path needs, deduplicated; empty for public
 * paths. Every decoded form and both segment readings are checked and all
 * features found are required together, so an encoding trick can only make the
 * gate stricter.
 */
export function featuresForPath(relPath: string): Feature[] {
  const out = new Set<Feature>();
  for (const { area, segments } of hits(relPath)) {
    const sub = bareSegment(segments[1] ?? "");
    const config = STAFF_AREAS[area];
    const routes: Readonly<Record<string, Feature>> = config.routes;
    const feature = Object.hasOwn(routes, sub) ? (routes[sub] as Feature) : config.feature;
    if (feature) out.add(feature);
  }
  return [...out];
}

/**
 * Public (no login) tenant paths that need a plan feature: the booking page `/book` (spec 004 AC 4), the queue's
 * join page `/queue` and the entrance screen `/queue/screen` (spec 005 AC 3, 8). Exact paths only.
 * `/book/<token>` and `/queue/<token>`, the private links, deliberately need no feature: they keep working
 * after a downgrade so the guest can still see and cancel or leave (spec 004 AC 7, spec 005 AC 4).
 */
export const PUBLIC_FEATURE_PATHS = {
  book: "reservations",
  queue: "queue",
} as const satisfies Record<string, Feature>;

/** `/queue/screen`: the one second segment under `/queue` that is not a token and needs the feature. */
export const QUEUE_SCREEN_SEGMENT = "screen";

/**
 * Features a PUBLIC tenant-relative path needs: `/book`, `/queue` and `/queue/screen` and only those (a
 * trailing slash and the encoded or `.rsc` variants count; `/book/<anything>` and `/queue/<token>` do not).
 * Every decoded form and both segment readings are checked and any hit counts, so an encoding trick can only
 * make the gate stricter.
 */
export function publicFeaturesForPath(relPath: string): Feature[] {
  const out = new Set<Feature>();
  for (const candidate of pathCandidates(relPath)) {
    for (const segments of segmentViews(candidate)) {
      const name = bareSegment(segments[0] ?? "");
      if (!Object.hasOwn(PUBLIC_FEATURE_PATHS, name)) continue;
      const feature = PUBLIC_FEATURE_PATHS[name as keyof typeof PUBLIC_FEATURE_PATHS];
      if (segments.length === 1) out.add(feature);
      else if (
        name === "queue" &&
        segments.length === 2 &&
        bareSegment(segments[1] ?? "") === QUEUE_SCREEN_SEGMENT
      ) {
        out.add(feature);
      }
    }
  }
  return [...out];
}

/** May `role` open `area`? */
export function roleMayOpen(area: StaffAreaName, role: TenantRole): boolean {
  const roles: readonly TenantRole[] | null = STAFF_AREAS[area].roles;
  return roles === null || roles.includes(role);
}

/**
 * May `role` open this tenant-relative path, given `roleRoutes`? Every decoded form and both segment readings are
 * checked and any denial counts (an encoding trick can only make it stricter). The area root of a narrowed role
 * is denied here; `roleLanding` says where to send it instead.
 */
export function roleMayOpenPath(relPath: string, role: TenantRole): boolean {
  return hits(relPath).every(({ area, segments }) =>
    roleMayOpenRoute(area, role, bareSegment(segments[1] ?? "")),
  );
}

/**
 * Where a role narrowed by `roleRoutes` is sent when it asks for the root of an area (`/pos` -> `/pos/kitchen`),
 * or null. Only when EVERY reading of the path is that root, so `/pos/kitchen/..%2F..%2Fpos` stays a 403.
 */
export function roleLanding(relPath: string, role: TenantRole): string | null {
  const all = hits(relPath);
  if (all.length === 0) return null;
  let landing: string | null = null;
  for (const { area, segments } of all) {
    const allowed = (STAFF_AREAS[area] as AreaConfig).roleRoutes?.[role];
    if (allowed === undefined || segments.length !== 1) return null;
    const first = allowed[0];
    if (first === undefined) return null;
    const to = `/${area}/${first}`;
    if (landing !== null && landing !== to) return null;
    landing = to;
  }
  return landing;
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
