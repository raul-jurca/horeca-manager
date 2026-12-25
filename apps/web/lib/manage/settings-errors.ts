import { MANAGE_ERROR_CODES } from "@repo/shared";

/**
 * Why a `/manage/settings` or `/manage/menu` action failed (spec 006 AC 6-13). Codes, not sentences; the pages map
 * them to copy. The database `hint` is never shown.
 *
 * Guard (`requireManage`): `signed_out`, `forbidden`, `access_off`, `not_in_plan`, `reauth_required`.
 * Database:
 * - `owner_only`: 42501 with detail `timezone` or `country` (a manager sent a changed value); `detail` says which.
 * - `invalid_input`: bad input, from the schema or the database (22023). `detail` is the field when the database
 *   named it (`name`, `phone`, `symbol`, `separators`, `price_minor`, `category_id`, `rows`, `weekday`, ...).
 * - `hours_overlap` (MG001): `detail` is the weekday (0 = Monday) of the first overlapping pair.
 * - `timezone_blocked` (MG008): `blockers` lists what blocks the change: `orders`, `reservations`, `queue`.
 * - `category_not_empty` (MG002): the category still has non-archived items.
 * - `too_many_public_items` (MG009): more than four dishes picked for the public page.
 * - `not_found` (MG010): no such category or item here, or the item is archived.
 * - `demo_locked` (MG014): the demo restaurant's name, description, address and phone are read-only.
 * - `unavailable`: anything else (also a malformed answer).
 */
export const SETTINGS_ACTION_ERRORS = [
  "invalid_input",
  "signed_out",
  "forbidden",
  "access_off",
  "not_in_plan",
  "reauth_required",
  "owner_only",
  "hours_overlap",
  "timezone_blocked",
  "category_not_empty",
  "too_many_public_items",
  "not_found",
  "demo_locked",
  "unavailable",
] as const;
export type SettingsActionError = (typeof SETTINGS_ACTION_ERRORS)[number];

export const TIMEZONE_BLOCKERS = ["orders", "reservations", "queue"] as const;
export type TimezoneBlocker = (typeof TIMEZONE_BLOCKERS)[number];

export type SettingsActionFailure = {
  ok: false;
  error: SettingsActionError;
  /** The field (`invalid_input`, `owner_only`) or the weekday (`hours_overlap`), when there is one. */
  detail?: string;
  /** `timezone_blocked` only. */
  blockers?: TimezoneBlocker[];
};
export type SettingsActionResult<T = undefined> = { ok: true; data: T } | SettingsActionFailure;

/** The only `detail` values the database puts on these errors (field names, a weekday); anything else is dropped. */
export const DETAILS = new Set([
  "name",
  "description",
  "address",
  "phone",
  "timezone",
  "country",
  "symbol",
  "position",
  "space",
  "decimal_separator",
  "thousands_separator",
  "separators",
  "rows",
  "weekday",
  "opens_at",
  "closes_at",
  "station",
  "category_id",
  "price_minor",
  "allergens",
  "dietary",
  "to_index",
  "featured",
  "profile",
  "shown",
  "title",
  "item_ids",
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
]);

/** The top-level field a Zod issue names, when it is one of the known fields (the UI highlights it). */
export function fieldOfIssue(issue: { path: PropertyKey[] } | undefined): string | undefined {
  const top = issue?.path[0];
  return typeof top === "string" && DETAILS.has(top) ? top : undefined;
}

/** A PostgREST error of a `manage_*` call -> the action failure. `details` is the database's `detail`. */
export function mapSettingsRpcError(
  error: { code?: string; details?: string | null } | null | undefined,
): SettingsActionFailure {
  const detail = error?.details && DETAILS.has(error.details) ? error.details : undefined;
  const rawDetail = error?.details ?? "";
  switch (error?.code) {
    case MANAGE_ERROR_CODES.forbidden:
      return detail === "timezone" || detail === "country"
        ? { ok: false, error: "owner_only", detail }
        : { ok: false, error: "forbidden" };
    case MANAGE_ERROR_CODES.invalid_input:
      return { ok: false, error: "invalid_input", ...(detail ? { detail } : {}) };
    case MANAGE_ERROR_CODES.hours_overlap:
      return { ok: false, error: "hours_overlap", ...(detail ? { detail } : {}) };
    case MANAGE_ERROR_CODES.timezone_blocked: {
      const blockers = rawDetail
        .split(",")
        .filter((b): b is TimezoneBlocker => (TIMEZONE_BLOCKERS as readonly string[]).includes(b));
      return { ok: false, error: "timezone_blocked", blockers };
    }
    case MANAGE_ERROR_CODES.category_not_empty:
      return { ok: false, error: "category_not_empty" };
    case MANAGE_ERROR_CODES.too_many_public_dishes:
      return { ok: false, error: "too_many_public_items" };
    case MANAGE_ERROR_CODES.not_found:
      return { ok: false, error: "not_found" };
    case MANAGE_ERROR_CODES.demo_locked:
      return { ok: false, error: "demo_locked", ...(detail ? { detail } : {}) };
    case MANAGE_ERROR_CODES.reauth_required:
      return { ok: false, error: "reauth_required" }; // MG017: no live manage session in the database
    case "PL001":
      return { ok: false, error: "not_in_plan" };
    default:
      return { ok: false, error: "unavailable" };
  }
}
