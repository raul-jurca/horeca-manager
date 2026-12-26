"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { getRequestsSummaryAction } from "@/app/r/[tenant]/pos/requests/actions";
import type { RequestsSummary } from "@/lib/requests/types";
import { useRequestsSignal } from "@/components/requests/RequestsLive";
import { litTableIds } from "@/lib/domain/requests/inbox";
import { clockOffset, serverNow } from "@/lib/realtime/clock";
import { useNow } from "./use-now";

/**
 * The tables to mark "Calling" on the map (spec 008 AC 26): those with an open guest call or extras request. Starts
 * from the page's read, refetches on every `:requests` signal (through the `RequestsLive` context: one channel per
 * topic per client) and drops a marker when its request expires, which nothing broadcasts. `initial` is null for a
 * role or plan without the inbox: nothing is read and the set stays empty.
 */
export function useCallingTables(
  slug: string,
  initial: RequestsSummary | null,
): ReadonlySet<string> {
  const [summary, setSummary] = useState(initial);
  const [offset, setOffset] = useState(() =>
    initial ? clockOffset(initial.serverTime, Date.now()) : 0,
  );
  const requestId = useRef(0);
  const enabled = initial !== null;

  const reload = useCallback(async () => {
    if (!enabled) return;
    const id = ++requestId.current;
    try {
      const res = await getRequestsSummaryAction(slug);
      if (id !== requestId.current || !res.ok) return;
      setSummary(res.data);
      setOffset(clockOffset(res.data.serverTime, Date.now()));
    } catch {
      // keep the markers on screen; the next signal retries
    }
  }, [slug, enabled]);

  useRequestsSignal({ onChange: () => void reload(), onSubscribed: () => void reload() });

  // `now` is 0 on the server and during hydration: the database clock stands in until the first tick.
  const now = useNow();
  return useMemo(() => {
    if (!summary) return new Set<string>();
    const at = now > 0 ? serverNow(offset, now) : Date.parse(summary.serverTime);
    return litTableIds(summary.calling, at);
  }, [summary, offset, now]);
}
