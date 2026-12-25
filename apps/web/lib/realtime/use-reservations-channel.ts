"use client";

import { useTenantChannel, type TenantChannelStatus } from "./use-tenant-channel";

/**
 * Subscribe to `tenant:<tenantId>:reservations` (spec 004 AC 9). The broadcast payload carries only the
 * reservation id, the action, the status, `starts_at` and `table_id` (never a name, phone, email or
 * note), so it is a reload signal: refetch the day snapshot in both callbacks. The channel is private
 * and needs the signed-in user's JWT, with the feature and owner, manager, host or waiter (not kitchen) (the `realtime.messages`
 * policy); anyone else's subscription is refused.
 */
export function useReservationsChannel(opts: {
  tenantId: string;
  /** A change was broadcast (debounced). Refetch. */
  onChange: () => void;
  /** (Re)subscribed or token refreshed: refetch, changes in between were missed. */
  onSubscribed: () => void;
  debounceMs?: number;
}): TenantChannelStatus {
  return useTenantChannel({ ...opts, topic: "reservations" });
}
