"use server";

import * as settings from "@/lib/manage/settings";

/**
 * Server Actions of `/manage/settings` (spec 006 AC 6-8). Thin on purpose: the logic is in `lib/manage/settings.ts`.
 * Each takes the route slug (re-resolved to the tenant id on the server) and one input object, and returns
 * `{ ok: true, data } | { ok: false, error, detail?, blockers? }` (error keys: `lib/manage/settings-errors.ts`).
 * Nothing here trusts a tenant id from the client, and every call starts with `requireManage`.
 *
 * - `updateProfileAction(slug, { name, description?, address?, phone?, timezone?, country? })` -> `ManageProfile`
 *   (`timezone` and `country` are owner-only; `timezone_blocked` carries `blockers`)
 * - `updateMoneyDisplayAction(slug, { symbol, position, space, decimal_separator, thousands_separator })`
 *   -> `TenantMoneyFormat`
 * - `replaceHoursAction(slug, { rows: [{ weekday, opens_at, closes_at }] })` -> `EditorWeek` (`hours_overlap` carries
 *   the weekday as `detail`)
 */
export async function updateProfileAction(slug: string, input: unknown) {
  return settings.updateProfile(slug, input);
}
export async function updateMoneyDisplayAction(slug: string, input: unknown) {
  return settings.updateMoneyDisplay(slug, input);
}
export async function replaceHoursAction(slug: string, input: unknown) {
  return settings.replaceHours(slug, input);
}
