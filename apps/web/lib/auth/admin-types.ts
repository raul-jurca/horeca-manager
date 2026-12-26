import type { RateLimitedResult } from "@/lib/rate-limit/result";

/**
 * Why a platform admin action failed. Codes, not sentences: the UI maps them with `adminErrorMessage`.
 * - `invalid_credentials`: wrong password OR a valid account that is not a platform admin (same text).
 * - `signed_out`: no session. `forbidden`: signed in but not an admin (or the database refused).
 * - `reauth_required`: admin without a valid (or with an idle-expired) re-auth token.
 * - `not_found` / `open_orders`: from `set_tenant_currency` (AD001 / AD002).
 * - `slug_reserved`, `slug_taken`, `tenant_not_empty`, `invite_exists`, `invite_not_open`: from the
 *   onboarding functions (AD003 to AD007).
 * - `invite_rate_limited` (AD008): the invite was sent 5 times in the last hour. `invite_demo_account`
 *   (AD009): the email belongs to a demo-only account, which never becomes an owner.
 * - `tenant_deactivated` (AD010): invites to a deactivated restaurant. `tenant_is_demo` (AD011): the demo tenant cannot
 *   be deactivated. `stale_billing` (AD012): Mark as paid was pressed on a date that is no longer the stored one.
 * - `email_failed`: the invite is marked sent but Auth could not send the email; send it again.
 */
export type AdminActionError =
  | "invalid_input"
  | "invalid_credentials"
  | "signed_out"
  | "forbidden"
  | "reauth_required"
  | "not_found"
  | "open_orders"
  | "slug_reserved"
  | "slug_taken"
  | "tenant_not_empty"
  | "invite_exists"
  | "invite_not_open"
  | "invite_rate_limited"
  | "invite_demo_account"
  | "tenant_deactivated"
  | "tenant_is_demo"
  | "stale_billing"
  | "email_failed"
  | "unavailable";

export type AdminActionResult<T = undefined> =
  { ok: true; data: T } | { ok: false; error: AdminActionError };

/** Result of the form actions that redirect on success. */
export type AdminFormResult = { ok: false; error: AdminActionError } | RateLimitedResult;

declare const verifiedAdmin: unique symbol;

/**
 * Who is signed in as a platform admin with a valid token. Branded: only `requireAdmin` and
 * `requireAdminResult` (lib/auth/require-admin.ts) produce one, so `adminRpc` cannot be handed an id that did
 * not come from the checked session.
 */
export type AdminContext = { userId: string; email: string; readonly [verifiedAdmin]: true };
