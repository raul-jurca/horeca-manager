import {
  adminSlugSchema,
  isReservedTenantSlug,
  overLimits,
  type AdminPlanUsageRow,
  type InviteState,
} from "@repo/shared";

/** Why a slug cannot be used, or null. The database stays the authority (`slug_reserved`, `slug_taken`). */
export type SlugProblem = "empty" | "too_short" | "too_long" | "format" | "reserved";

/** Live check of the slug field of the "New restaurant" form. */
export function slugProblem(slug: string): SlugProblem | null {
  if (slug === "") return "empty";
  if (slug.length < 3) return "too_short";
  if (slug.length > 40) return "too_long";
  if (!adminSlugSchema.safeParse(slug).success) return "format";
  if (isReservedTenantSlug(slug)) return "reserved";
  return null;
}

/** A name proposed as a slug: lowercase ASCII, hyphens between words. */
export function slugFromName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

/**
 * What an admin can do with an invite in each state (the database refuses the rest with `invite_not_open`).
 * `send`: first send of an open invite that was never sent. `resend`: an open invite that was sent (the
 * database allows 5 sends per invite per hour). An expired invite is re-issued, not resent.
 */
export function inviteActions(state: InviteState): {
  send: boolean;
  resend: boolean;
  revoke: boolean;
  reissue: boolean;
} {
  switch (state) {
    case "open_unsent":
      return { send: true, resend: false, revoke: true, reissue: true };
    case "open_sent":
      return { send: false, resend: true, revoke: true, reissue: true };
    case "expired":
      return { send: false, resend: false, revoke: false, reissue: true };
    default:
      return { send: false, resend: false, revoke: false, reissue: false };
  }
}

/**
 * The limits a plan would exceed with the restaurant's current staff and areas, for the "Change plan"
 * warning. Existing staff and areas are kept on a downgrade; only new ones are refused (spec 013, PL002).
 */
export function planWarning(
  usage: readonly AdminPlanUsageRow[],
  target: string,
): { kind: "staff" | "areas"; count: number; max: number }[] {
  const row = usage.find((u) => u.plan_code === target);
  if (!row) return [];
  return overLimits(row).map((kind) =>
    kind === "staff"
      ? { kind, count: row.staff_count, max: row.max_staff ?? 0 }
      : { kind, count: row.area_count, max: row.max_areas ?? 0 },
  );
}
