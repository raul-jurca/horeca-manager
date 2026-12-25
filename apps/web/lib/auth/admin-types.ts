/**
 * Why a platform admin action failed. Codes, not sentences: the UI maps them with `adminErrorMessage`.
 * - `invalid_credentials`: wrong password OR a valid account that is not a platform admin (same text).
 * - `signed_out`: no session. `forbidden`: signed in but not an admin (or the database refused).
 * - `reauth_required`: admin without a valid (or with an idle-expired) re-auth token.
 * - `not_found` / `open_orders`: from `set_tenant_currency` (AD001 / AD002).
 * - `slug_reserved`, `slug_taken`, `tenant_not_empty`, `invite_exists`, `invite_not_open`: from the
 *   onboarding functions (AD003 to AD007).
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
  | "unavailable";

export type AdminActionResult<T = undefined> =
  { ok: true; data: T } | { ok: false; error: AdminActionError };

/** Result of the form actions that redirect on success. */
export type AdminFormResult = { ok: false; error: AdminActionError };

/** Who is signed in as a platform admin with a valid token. */
export type AdminContext = { userId: string; email: string };
