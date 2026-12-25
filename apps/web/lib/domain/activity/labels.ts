import { ACTIVITY_ADMIN_LABEL, type ActivityRow } from "@repo/shared";

/**
 * How the log names the person behind a row (spec 006 amendment 1 AC 6, plan U23). Pure: no framework imports.
 *
 * - `admin`: "Platform admin" (there is no admin profile with a name). `system`: "System". `guest`: "Guest".
 * - a member with a name: the name, plus "(former staff)" when the member is no longer active.
 * - a member without a name (snapshot null, or a reservation or queue row whose user was removed): "Former staff".
 *
 * `role` is the role at the time for an order or table row, the current role for a booking or queue row; null when
 * unknown. It is shown next to the name, never instead of it.
 */
export const ACTOR_LABELS = {
  admin: ACTIVITY_ADMIN_LABEL,
  system: "System",
  guest: "Guest",
  formerStaff: "Former staff",
  formerStaffSuffix: "(former staff)",
} as const;

export type ActorLabel = {
  /** The name or the fixed label, without the suffix. */
  name: string;
  /** "(former staff)" when a named member is no longer active; else null. */
  suffix: string | null;
  role: string | null;
};

type ActorFields = Pick<
  ActivityRow,
  "actor_kind" | "actor_name" | "actor_role" | "actor_active" | "actor_user_id"
>;

export function actorLabel(row: ActorFields): ActorLabel {
  switch (row.actor_kind) {
    case "admin":
      return { name: ACTOR_LABELS.admin, suffix: null, role: null };
    case "system":
      return { name: ACTOR_LABELS.system, suffix: null, role: null };
    case "guest":
      return { name: ACTOR_LABELS.guest, suffix: null, role: null };
    case "member": {
      const name = row.actor_name?.trim();
      if (!name) return { name: ACTOR_LABELS.formerStaff, suffix: null, role: null };
      return {
        name,
        suffix: row.actor_active === false ? ACTOR_LABELS.formerStaffSuffix : null,
        role: row.actor_role,
      };
    }
  }
}

/** The label as one string, for a select option or an accessible name: "Ana Pop (former staff)". */
export function actorText(row: ActorFields): string {
  const l = actorLabel(row);
  return l.suffix ? `${l.name} ${l.suffix}` : l.name;
}

/** "owner" -> "Owner". Unknown text is passed on with its first letter raised; null stays null. */
export function roleText(role: string | null): string | null {
  if (!role) return null;
  return role.charAt(0).toUpperCase() + role.slice(1).replaceAll("_", " ");
}
