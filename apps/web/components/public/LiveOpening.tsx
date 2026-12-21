import { connection } from "next/server";
import type { OpeningHours } from "@repo/shared";
import { getOpeningStatus, groupHoursByWeekday } from "@/lib/domain/opening-status";
import { HoursTable } from "./HoursTable";
import { OpenStatusLine } from "./OpenStatus";

/**
 * Request-time parts of the restaurant page (plan L4). Both wait for a real
 * request with `connection()` and then read the clock, so the rest of the page
 * stays in the cached shell. Put each inside its own `<Suspense>`.
 */
export async function LiveOpenStatus({
  hours,
  timezone,
}: {
  hours: readonly OpeningHours[];
  timezone: string;
}) {
  await connection();
  const now = new Date();
  const status = getOpeningStatus(hours, timezone, now);
  return (
    <OpenStatusLine open={status.open} changesAt={status.changesAt} now={now} timezone={timezone} />
  );
}

export async function LiveHoursTable({
  hours,
  timezone,
}: {
  hours: readonly OpeningHours[];
  timezone: string;
}) {
  await connection();
  const { today } = getOpeningStatus(hours, timezone, new Date());
  return <HoursTable days={groupHoursByWeekday(hours)} today={today} />;
}
