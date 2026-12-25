import type { TenantMoneyFormat } from "@repo/shared";
import { currencyDecimals, formatMoney } from "@/lib/format/money";

/**
 * Display helpers of the stats dashboard (spec 006 AC 30-32). Pure: no framework imports. Dates are tenant-local
 * `YYYY-MM-DD` strings; they are read as UTC noon so no timezone shifts the day.
 */

const dayFmt = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const weekdayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

const atNoon = (day: string) => new Date(`${day}T12:00:00Z`);

/** "Fri 18 Dec". */
export function dayLabel(day: string): string {
  return dayFmt.format(atNoon(day)).replace(",", "");
}

/** "Fri 18" (axis tick of the week chart). */
export function weekTick(day: string): string {
  return `${weekdayFmt.format(atNoon(day))} ${Number(day.slice(8, 10))}`;
}

/** "12 Dec – 18 Dec" for a range. */
export function rangeLabel(from: string, to: string): string {
  const short = (d: string) => dayLabel(d).split(" ").slice(1).join(" ");
  return `${short(from)} – ${short(to)}`;
}

/** The time of day (`HH:MM`, 24 hours) of an ISO instant in the tenant's timezone. Empty for an unreadable instant. */
export function formatClock(iso: string, timeZone: string): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(t);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "13:00–14:00" for hour 13; "23:00–00:00" for 23. */
export function hourSpan(hour: number): string {
  return `${pad(hour)}:00–${pad((hour + 1) % 24)}:00`;
}

export const hourTick = (hour: number) => pad(hour);

/** A bar's height in percent of the tallest: at least 2 for a non-zero value so it stays visible, 0 for none. */
export function barPercent(value: number, max: number): number {
  if (value <= 0 || max <= 0) return 0;
  return Math.max(2, Math.round((value / max) * 100));
}

/** A bar label: the amount in whole units, no symbol ("1.890"). The block's heading names the currency. */
export function formatAmountWhole(
  minor: number,
  format: TenantMoneyFormat,
  currency: string,
): string {
  const decimals = currencyDecimals(currency);
  const unit = 10 ** decimals;
  const bare: TenantMoneyFormat = { ...format, currency, currency_symbol: "", symbol_space: false };
  const text = formatMoney(Math.round(minor / unit) * unit, bare, currency);
  const zeros = decimals > 0 ? `${format.decimal_separator}${"0".repeat(decimals)}` : "";
  return zeros && text.endsWith(zeros) ? text.slice(0, -zeros.length) : text;
}
