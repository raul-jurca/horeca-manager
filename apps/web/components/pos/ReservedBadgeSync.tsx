"use client";

import { useEffect } from "react";
import { useReservationsChannel } from "@/lib/realtime/use-reservations-channel";

/** How often a booking that is about to enter the booking window is looked for (ms). */
export const BADGE_REFRESH_MS = 60_000;

/**
 * Keeps the map's "Reserved hh:mm" badges current: refetch on every reservation event (and when the
 * channel (re)subscribes) and every minute, because a booking enters the window with time alone.
 * Renders nothing. Mount it only when the plan has the reservations feature (the channel needs it).
 */
export function ReservedBadgeSync({
  tenantId,
  onRefresh,
}: {
  tenantId: string;
  onRefresh: () => void;
}) {
  useReservationsChannel({ tenantId, onChange: onRefresh, onSubscribed: onRefresh });
  useEffect(() => {
    const id = setInterval(onRefresh, BADGE_REFRESH_MS);
    return () => clearInterval(id);
  }, [onRefresh]);
  return null;
}
