import { BILLING_DUE_SOON_DAYS, type BillingPeriod, type BillingState } from "@repo/shared";

/**
 * Billing by hand (spec 009 amendment 3, AC 3 and 4). Pure functions over ISO `"YYYY-MM-DD"` strings: no `Date` is
 * built from local time, so the result never depends on the machine's time zone. The SQL twins are
 * `private.billing_next_date` and `private.billing_state`; both read `packages/shared/src/billing-cases.json`.
 */

type Ymd = { y: number; m: number; d: number };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parse(iso: string): Ymd {
  const match = ISO_DATE.exec(iso);
  if (!match) throw new RangeError(`Not an ISO date: ${iso}`);
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) {
    throw new RangeError(`Not a calendar date: ${iso}`);
  }
  return { y, m, d };
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

/** Days in a month, `m` 1 to 12. Day 0 of the next month is the last day of this one (UTC, so no zone applies). */
export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const a = parse(from);
  const b = parse(to);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

/**
 * One period after `date`, on the anchor day clamped to the last day of the target month. The anchor, not the date's
 * own day, is what stops the date from drifting: 31 Jan, 28 Feb, 31 Mar, 30 Apr.
 */
export function nextBillingDate(date: string, period: BillingPeriod, anchorDay: number): string {
  if (!Number.isInteger(anchorDay) || anchorDay < 1 || anchorDay > 31) {
    throw new RangeError(`Anchor day out of range: ${anchorDay}`);
  }
  const { y, m } = parse(date);
  const index = y * 12 + (m - 1) + (period === "monthly" ? 1 : 12);
  const ty = Math.floor(index / 12);
  const tm = (index % 12) + 1;
  return `${pad(ty, 4)}-${pad(tm, 2)}-${pad(Math.min(anchorDay, daysInMonth(ty, tm)), 2)}`;
}

/** The day of an ISO date, which becomes the anchor when an admin types a date. */
export function anchorOf(date: string): number {
  return parse(date).d;
}

/**
 * The billing state and its day count: days late (overdue) or days ahead (due soon, ok); null days for complimentary and
 * not set. Due soon is today up to 7 days ahead.
 */
export function billingState(
  today: string,
  tenant: { complimentary: boolean; next_billing_on: string | null },
): { state: BillingState; days: number | null } {
  if (tenant.complimentary) return { state: "complimentary", days: null };
  if (tenant.next_billing_on === null) return { state: "not_set", days: null };
  const ahead = daysBetween(today, tenant.next_billing_on);
  if (ahead < 0) return { state: "overdue", days: -ahead };
  return { state: ahead <= BILLING_DUE_SOON_DAYS ? "due_soon" : "ok", days: ahead };
}

/**
 * Today's date in a time zone, as ISO. The same day SQL gets from `now() at time zone tenants.timezone`. `Intl` is
 * the only place a zone is applied.
 */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export type BillingBadgeTone = "neutral" | "info" | "warning" | "danger" | "success";

/**
 * The badge of a billing state, or null for `ok` (only the date shows). The wording is fixed by the spec:
 * Due today, Due tomorrow, Due in N days, Overdue by N days, Complimentary, Billing not set.
 */
export function billingBadge(
  state: BillingState,
  days: number | null,
): { label: string; tone: BillingBadgeTone } | null {
  switch (state) {
    case "complimentary":
      return { label: "Complimentary", tone: "info" };
    case "not_set":
      return { label: "Billing not set", tone: "neutral" };
    case "overdue": {
      const n = days ?? 0;
      return { label: `Overdue by ${n} ${n === 1 ? "day" : "days"}`, tone: "danger" };
    }
    case "due_soon": {
      const n = days ?? 0;
      return {
        label: n === 0 ? "Due today" : n === 1 ? "Due tomorrow" : `Due in ${n} days`,
        tone: "warning",
      };
    }
    case "ok":
      return null;
  }
}

/** "Bills on day 31". The date clamps to a shorter month's last day; the anchor stays. */
export function anchorLabel(anchorDay: number): string {
  return `Bills on day ${anchorDay}`;
}
