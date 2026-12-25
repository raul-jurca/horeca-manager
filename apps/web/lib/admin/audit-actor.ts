import type { AdminAuditRow } from "@repo/shared";
import { ADMIN_COPY } from "@/lib/copy/admin";

/**
 * Audit actions written by the INVITEE, not by a platform admin: `accept_invite` and `promote_to_owner` store
 * the invitee's user id in `admin_user_id` (spec 010 AC 10, migration 20270101000000). Labelling them as an
 * admin would be wrong, so the view says "Invitee" and, where the row carries it, the invited email.
 */
const INVITEE_ACTIONS = new Set(["accept_invite", "promote_to_owner"]);

export function auditActorLabel(row: Pick<AdminAuditRow, "action" | "details">): string {
  if (!INVITEE_ACTIONS.has(row.action)) return ADMIN_COPY.audit.actorAdmin;
  const email = row.details["email"];
  return typeof email === "string" && email !== ""
    ? ADMIN_COPY.audit.actorInvitee(email)
    : ADMIN_COPY.audit.actorInviteeUnknown;
}
