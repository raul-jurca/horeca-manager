"use client";

import { useCallback, useRef } from "react";
import { tablesEventSchema, type TablesEvent } from "@repo/shared";
import { useTenantChannel, type TenantChannelStatus } from "./use-tenant-channel";

/**
 * Subscribe to `tenant:<tenantId>:tables` (spec 006 AC 18, plan U13). A save in `/manage/tables` broadcasts
 * `{ id, kind, action }` (ids only). Each payload is parsed with `tablesEventSchema`; a malformed one is ignored
 * (it neither calls `onEvent` nor reloads). `onEvent` gets the last valid event of a burst, debounced (150 ms by
 * default), and is a reload signal: refresh the map. `onSubscribed` runs when the channel (re)subscribes or the token
 * is refreshed, because events sent in between were missed. The channel is private: it needs the user's JWT and an
 * active member of the tenant (the `realtime.messages` policy).
 */
export function useTablesChannel(
  tenantId: string,
  onEvent: (event: TablesEvent) => void,
  opts: { onSubscribed?: () => void; debounceMs?: number } = {},
): TenantChannelStatus {
  const last = useRef<TablesEvent | null>(null);
  const accept = useCallback((payload: unknown) => {
    const parsed = tablesEventSchema.safeParse(payload);
    if (!parsed.success) return false;
    last.current = parsed.data;
    return true;
  }, []);
  const onChange = useCallback(() => {
    const event = last.current;
    last.current = null;
    if (event) onEvent(event);
  }, [onEvent]);
  return useTenantChannel({
    tenantId,
    topic: "tables",
    accept,
    onChange,
    onSubscribed: opts.onSubscribed ?? noop,
    ...(opts.debounceMs !== undefined ? { debounceMs: opts.debounceMs } : {}),
  });
}

const noop = () => {};
