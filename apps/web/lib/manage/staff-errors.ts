import { MANAGE_ERROR_CODES } from "@repo/shared";

/**
 * Why a `/manage/staff` action failed (spec 006 AC 22-27). Codes, not sentences; the staff page maps them to copy.
 *
 * Guard (`requireManage`): `signed_out`, `forbidden` (not an active owner or manager here), `access_off`,
 * `not_in_plan`, `reauth_required`.
 * Database:
 * - `role_rule`: the Q-Z rule (a manager touches host and waiter members only; only an owner touches managers).
 * - `self`: nobody changes, turns off or removes themselves.
 * - `owner_invite` / `owner_role`: owners are invited by the platform admin; nobody is made an owner here, and a
 *   restaurant owner can neither resend nor revoke an owner invite ("managed by the platform").
 * - `already_member`: the email already belongs to a member, active OR turned off (copy: "already on your team;
 *   turn them on instead").
 * - `role_not_in_plan`: PL001, the plan does not offer the role the caller sent (the page knows which).
 * - `max_staff`: PL002, "Your plan allows N staff accounts".
 * - `last_owner` (MG007), `not_found` (MG010), `invite_exists` (MG011), `invite_not_open` (MG012),
 *   `invite_rate_limited` (MG013, no detail: this invite was sent 5 times in the last hour) and
 *   `invite_rate_limited_tenant` (MG013, detail `tenant`: the restaurant sent 20 invite emails in the last hour,
 *   new and resent). The page maps the keys to its own copy; the database `hint` is never shown.
 * - `demo_locked` (MG014); `demo_locked_members`, `demo_locked_invites` and `demo_locked_account` say which.
 * - `invalid_input`: bad input (schema or database).
 * - `email_failed`: the invite is saved and marked sent, but the email could not be sent; Resend tries again.
 * - `unavailable`: anything else.
 */
export const STAFF_ACTION_ERRORS = [
  "invalid_input",
  "signed_out",
  "forbidden",
  "access_off",
  "not_in_plan",
  "reauth_required",
  "role_rule",
  "self",
  "owner_invite",
  "owner_role",
  "already_member",
  "role_not_in_plan",
  "max_staff",
  "last_owner",
  "not_found",
  "invite_exists",
  "invite_not_open",
  "invite_rate_limited",
  "invite_rate_limited_tenant",
  "demo_locked_members",
  "demo_locked_invites",
  "demo_locked_account",
  "email_failed",
  "unavailable",
] as const;
export type StaffActionError = (typeof STAFF_ACTION_ERRORS)[number];

export type StaffActionResult<T = undefined> =
  { ok: true; data: T } | { ok: false; error: StaffActionError; invite_id?: string };

/** A PostgREST error of a `manage_*` call -> the action error. `details` is the database's `detail`. */
export function mapStaffRpcError(
  error: { code?: string; details?: string | null } | null | undefined,
): StaffActionError {
  const detail = error?.details ?? "";
  switch (error?.code) {
    case MANAGE_ERROR_CODES.forbidden:
      if (detail === "role_rule") return "role_rule";
      if (detail === "self") return "self";
      if (detail === "owner_invite") return "owner_invite";
      if (detail === "owner_role") return "owner_role";
      return "forbidden";
    case MANAGE_ERROR_CODES.invalid_input:
      return detail === "already_member" ? "already_member" : "invalid_input";
    case MANAGE_ERROR_CODES.reauth_required:
      return "reauth_required"; // MG017: no live manage session in the database (idle, closed, never opened)
    case "PL001":
      return "role_not_in_plan";
    case "PL002":
      return "max_staff";
    case MANAGE_ERROR_CODES.last_owner:
      return "last_owner";
    case MANAGE_ERROR_CODES.not_found:
      return "not_found";
    case MANAGE_ERROR_CODES.invite_exists:
      return "invite_exists";
    case MANAGE_ERROR_CODES.invite_not_open:
      return "invite_not_open";
    case MANAGE_ERROR_CODES.invite_rate_limited:
      return detail === "tenant" ? "invite_rate_limited_tenant" : "invite_rate_limited";
    case MANAGE_ERROR_CODES.demo_locked:
      if (detail === "invites") return "demo_locked_invites";
      if (detail === "demo_account") return "demo_locked_account";
      return "demo_locked_members";
    default:
      return "unavailable";
  }
}
