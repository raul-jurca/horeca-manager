"use client";

import { useMemo } from "react";
import type { GuestRequestStatusRow } from "@repo/shared";
import { createAnonBrowserClient } from "@/lib/supabase/anon-browser";
import { QueuePollError } from "@/lib/queue/poll-fetch";
import { usePoll, type PollResult } from "@/lib/queue/poll";
import { readGuestRequestStatus, type StatusClient } from "./read";

/** The page polls every 10 seconds while visible, like the queue page (spec 008 AC 10). No Realtime for anonymous visitors. */
export const GUEST_REQUEST_POLL_MS = 10_000;

/**
 * Poll `guest_request_status`. It reuses `usePoll` of the queue page: it pauses while the page is hidden, polls once when
 * it is shown again, backs off after an error and stops at a final answer. A final answer here is GR001 (the code was
 * replaced, or the table deleted): it surfaces as `terminal: "not_found"` and the page shows "This code no longer works".
 */
export function useGuestRequestStatus(opts: {
  slug: string;
  token: string;
  initialData: GuestRequestStatusRow;
  intervalMs?: number;
}): PollResult<GuestRequestStatusRow> {
  const client = useMemo(() => createAnonBrowserClient() as unknown as StatusClient, []);
  const { slug, token } = opts;
  return usePoll(
    async () => {
      const out = await readGuestRequestStatus(client, slug, token);
      if (out.kind === "ok") return out.status;
      if (out.kind === "gone") throw new QueuePollError({ code: "not_found", message: "gone" });
      throw new QueuePollError({ code: "internal", message: "poll failed" });
    },
    {
      resetKey: `${slug}/${token}`,
      intervalMs: opts.intervalMs ?? GUEST_REQUEST_POLL_MS,
      initialData: opts.initialData,
    },
  );
}
