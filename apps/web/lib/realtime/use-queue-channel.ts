"use client";

import { useTenantChannel, type TenantChannelStatus } from "./use-tenant-channel";

/**
 * Subscribe to `tenant:<tenantId>:queue` (spec 005 AC 7). The broadcast payload carries only the entry id, the
 * action, the status and `table_id` (never a name or a phone), so it is a reload signal: refetch the snapshot
 * (`getStaffQueueAction`) in both callbacks. The channel is private and needs the signed-in user's JWT, one of
 * owner, manager, host or waiter (not kitchen) and the feature `queue` (the `realtime.messages` policy); anyone else's subscription is refused.
 * Guests and the entrance screen do not use it: they poll (`lib/queue/poll.ts`, spec AC 5a).
 */
export function useQueueChannel(opts: {
  tenantId: string;
  /** A change was broadcast (debounced). Refetch. */
  onChange: () => void;
  /** (Re)subscribed or token refreshed: refetch, changes in between were missed. */
  onSubscribed: () => void;
  debounceMs?: number;
}): TenantChannelStatus {
  return useTenantChannel({ ...opts, topic: "queue" });
}
