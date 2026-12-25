import { MANAGER_MANAGED_ROLES, type StaffInviteRole, type TenantRole } from "@repo/shared";

/**
 * What the staff page OFFERS (spec 006 AC 22-27, Q-Z). Pure. The database re-checks every rule under the staff
 * lock (`role_rule`, `self`, `last_owner`, plan, limit, demo lock); this only keeps the controls honest.
 */

/** Roles the viewer may give (invite or change to): a manager only host and waiter, an owner every staff role. */
export function rolesViewerMayGive(
  viewer: TenantRole,
  invitable: readonly StaffInviteRole[],
): StaffInviteRole[] {
  if (viewer === "owner") return [...invitable];
  if (viewer === "manager")
    return invitable.filter((r) => (MANAGER_MANAGED_ROLES as readonly string[]).includes(r));
  return [];
}

/**
 * May the viewer change, turn off or remove this member? Never themselves, never an owner (owners are managed by
 * the platform), a manager only host and waiter members, an owner everyone else.
 */
export function viewerMayManageMember(
  viewer: TenantRole,
  member: { role: TenantRole; is_self: boolean },
): boolean {
  if (member.is_self || member.role === "owner") return false;
  if (viewer === "owner") return true;
  if (viewer === "manager") return member.role === "host" || member.role === "waiter";
  return false;
}

export type SeatSummary = {
  max_staff: number | null;
  active_members: number;
  open_invites: number;
};

/** Seats taken: active members plus open, unexpired invites (the database counts the same). */
export function seatsUsed(s: SeatSummary): number {
  return s.active_members + s.open_invites;
}

export function seatsFull(s: SeatSummary): boolean {
  return s.max_staff !== null && seatsUsed(s) >= s.max_staff;
}

export function seatsOver(s: SeatSummary): boolean {
  return s.max_staff !== null && seatsUsed(s) > s.max_staff;
}

/** "3 of 5 staff accounts", or "3 staff accounts" when the plan has no limit. */
export function seatsLine(s: SeatSummary): string {
  const used = seatsUsed(s);
  if (s.max_staff === null) return `${used} staff ${used === 1 ? "account" : "accounts"}`;
  return `${used} of ${s.max_staff} staff accounts`;
}

/** "Last active" as words, relative to `nowIso` (the server's clock, so server and client render the same). */
export function lastActiveText(iso: string | null, nowIso: string): string {
  if (!iso) return "Never";
  const mins = Math.floor((Date.parse(nowIso) - Date.parse(iso)) / 60_000);
  if (Number.isNaN(mins)) return "Never";
  if (mins < 2) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "Yesterday" : `${days} days ago`;
}

/** A calendar date in UTC, e.g. "12 Jan" (deterministic on server and client). */
export function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(iso));
}

/** "6 accounts · 5 active" (every member, turned-off ones included). */
export function accountsLine(members: readonly { active: boolean }[]): string {
  const active = members.filter((m) => m.active).length;
  return `${members.length} ${members.length === 1 ? "account" : "accounts"} · ${active} active`;
}

/** Roles that have at least one member, in the order of `order`, with their counts (the filter chips). */
export function roleCounts<R extends string>(
  members: readonly { role: R }[],
  order: readonly R[],
): { role: R; count: number }[] {
  return order
    .map((role) => ({ role, count: members.filter((m) => m.role === role).length }))
    .filter((c) => c.count > 0);
}

/** The members to show for a role filter (`null` = everyone). */
export function filterByRole<M extends { role: string }>(
  members: readonly M[],
  role: string | null,
): M[] {
  return role === null ? [...members] : members.filter((m) => m.role === role);
}
