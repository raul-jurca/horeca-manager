import { INVITE_ERROR_CODES } from "@repo/shared";
import type { AccountError } from "@/lib/account/types";
import type { RateLimitedResult } from "@/lib/rate-limit/result";

/**
 * Why accepting an invite failed. The invitee never learns more than this (spec 010 AC 10):
 * - `email_mismatch`: signed in with another address than the invite's (IV003). The page offers to sign out.
 * - `invite_unusable`: not found, accepted, revoked, not sent, expired, demo, or the address is not verified
 *   (IV001, IV002, IV004 to IV008, and a restaurant deleted at the same moment, 23503). One text for all.
 * - `password_required`: the caller has no password yet (IV009). The form keeps its values and asks for one.
 * Password and session problems reuse the account codes.
 */
export type InviteError = AccountError | "email_mismatch" | "invite_unusable" | "password_required";

export type InviteResult<T = undefined> =
  { ok: true; data: T } | { ok: false; error: InviteError; detail?: string } | RateLimitedResult;

/** A database error code (SQLSTATE) from `accept_invite` or `my_open_invites` -> the invite error. */
export function mapInviteRpcError(code: string | undefined): InviteError {
  switch (code) {
    case INVITE_ERROR_CODES.forbidden:
      return "signed_out";
    case INVITE_ERROR_CODES.invalid_input:
      return "invalid_input";
    case INVITE_ERROR_CODES.invite_email_mismatch:
      return "email_mismatch";
    case INVITE_ERROR_CODES.invite_password_required:
      return "password_required";
    case INVITE_ERROR_CODES.email_not_verified:
    case INVITE_ERROR_CODES.invite_not_found:
    case INVITE_ERROR_CODES.invite_accepted:
    case INVITE_ERROR_CODES.invite_revoked:
    case INVITE_ERROR_CODES.invite_not_sent:
    case INVITE_ERROR_CODES.invite_expired:
    case INVITE_ERROR_CODES.invite_demo:
    case "23503":
      return "invite_unusable";
    default:
      return "unavailable";
  }
}
