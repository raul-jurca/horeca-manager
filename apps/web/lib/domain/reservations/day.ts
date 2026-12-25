import { dayBounds } from "@/lib/domain/day-bounds";
import { instantsAtLocal, localDateOf, parseLocalDate } from "./local-time";

/** `YYYY-MM-DD` of the instant in the time zone. */
export function localDayString(now: number, timeZone: string): string {
  const d = localDateOf(now, timeZone);
  return `${String(d.year).padStart(4, "0")}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
}

/** [from, to) of a local calendar day (23, 24 or 25 hours on a DST change), as ISO strings. */
export function localDayBounds(day: string, timeZone: string): { from: string; to: string } {
  const noon = instantsAtLocal(parseLocalDate(day), 12 * 60, timeZone)[0];
  if (noon === undefined) throw new Error(`No local noon on ${day}`);
  return dayBounds(noon, timeZone);
}
