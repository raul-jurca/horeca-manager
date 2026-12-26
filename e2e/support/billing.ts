import { expect, type Locator } from "@playwright/test";
import { serviceDb } from "./invites";
import { untilHydrated } from "./manage-tables";

/** Support of the billing and deactivation e2e (spec 009 amendment 3, AC 20). Service role, local only. */

/** A calendar day as ISO, in a time zone, `offsetDays` from today: the date the admin types for "3 days ahead". */
export function isoDayIn(timeZone: string, offsetDays: number, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const shifted = new Date(Date.UTC(get("year"), get("month") - 1, get("day") + offsetDays));
  return shifted.toISOString().slice(0, 10);
}

/** "13 Apr 2027", the admin pages' date format (`formatAdminDate`: en-GB, medium, UTC). */
export function adminDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`),
  );
}

/**
 * Put a dedicated e2e restaurant back to active, whatever a failed test left. Only `run-` slugs: the shared
 * `e2e-*` restaurants, bistro and the demo tenant are never deactivated by a test, so never touched here.
 */
export async function reactivateRunTenant(slug: string): Promise<void> {
  if (!slug.startsWith("run-"))
    throw new Error(`refusing to touch ${slug}: only run-* restaurants`);
  const res = await serviceDb().from("tenants").update({ deactivated_at: null }).eq("slug", slug);
  if (res.error) throw new Error(`reactivate ${slug}: ${res.error.message}`);
}

/**
 * Do something that only works once React has hydrated (a controlled field, a button that opens a dialog), and retry
 * until `done` holds. A production build serves the HTML before the script runs, so a first `fill` or `click` can be
 * lost; the retry repeats the action after hydration. Keep `action` idempotent.
 */
export async function untilDone(action: () => Promise<unknown>, done: () => Promise<unknown>) {
  await expect(async () => {
    await action();
    await done();
  }).toPass({ timeout: 20_000, intervals: [250, 500, 1_000] });
}

/**
 * Type into a controlled input once React has hydrated it (`untilHydrated`: before that a `fill` only changes the
 * DOM, so state and the buttons that depend on it, like "Save billing", never see it, #234), then check the value. Idempotent, so it is safe
 * inside `untilDone`.
 */
export async function fillControlled(input: Locator, value: string) {
  await untilHydrated(input);
  await input.fill(value);
  await expect(input).toHaveValue(value);
}
