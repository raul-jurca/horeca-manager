"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createAnonBrowserClient } from "@/lib/supabase/anon-browser";
import {
  QueuePollError,
  pollLive,
  pollScreen,
  pollStatus,
  type LiveSnapshot,
  type RpcClient,
  type ScreenSnapshot,
  type StatusSnapshot,
} from "./poll-fetch";
import { nextPollDelay } from "./poll-schedule";

/** The live page polls every 10 s, the entrance screen every 5 s (plan U5). */
export const QUEUE_LIVE_POLL_MS = 10_000;
export const QUEUE_SCREEN_POLL_MS = 5_000;
export const QUEUE_STATUS_POLL_MS = 10_000;

export type PollResult<T> = {
  /** The last good answer (the server render's, until the first poll succeeds). */
  data: T | null;
  /** The latest poll failed: `data` is the last good state, shown as stale. */
  error: boolean;
  /**
   * Set when the server gave a final answer (`not_found`: the link is gone; `feature_not_in_plan`): polling has
   * stopped, because asking again cannot change it. `data` is still the last good state.
   */
  terminal: "not_found" | "feature_not_in_plan" | null;
  /** Poll now (a "retry" button). */
  refresh: () => void;
};

/**
 * Poll `fetcher` for the browser (spec AC 5a). It never runs inside a cached render and not on the server.
 * - Pauses while `document.hidden`; the next poll is at once when the page is visible again.
 * - Refreshes at once on `visibilitychange` (to visible) and on window `focus`.
 * - After an error the delay doubles up to 30 s (`nextPollDelay`) and returns to `intervalMs` on success.
 * - An error keeps the last good state; a slow poll is never overlapped by the next one.
 * - `initialData` (the server render) is shown first and the first poll waits one interval; without it the
 *   first poll runs at once.
 */
export function usePoll<T>(
  fetcher: () => Promise<T>,
  opts: {
    intervalMs: number;
    initialData?: T | null;
    enabled?: boolean;
    /** Change it to restart polling for another subject; callers should also `key` the component, as `data` is kept. */
    resetKey?: string;
  },
): PollResult<T> {
  const { intervalMs, enabled = true, resetKey } = opts;
  const [data, setData] = useState<T | null>(opts.initialData ?? null);
  const [error, setError] = useState(false);
  const [terminal, setTerminal] = useState<PollResult<T>["terminal"]>(null);
  const fetcherRef = useRef(fetcher);
  const runNow = useRef<() => void>(() => {});
  const hadInitial = useRef(opts.initialData != null);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let inflight = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const clear = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    const schedule = () => {
      clear();
      if (cancelled || document.hidden) return; // resumes on visibilitychange
      timer = setTimeout(() => void run(), nextPollDelay(intervalMs, failures));
    };
    const run = async () => {
      clear();
      if (cancelled || inflight || document.hidden) return;
      inflight = true;
      try {
        const next = await fetcherRef.current();
        if (cancelled) return;
        failures = 0;
        setData(next);
        setError(false);
      } catch (e) {
        if (cancelled) return;
        const code = e instanceof QueuePollError ? e.error.code : null;
        if (code === "not_found" || code === "feature_not_in_plan") {
          cancelled = true; // a final answer: stop, keep the last good state
          setTerminal(code);
          setError(true);
          return;
        }
        failures += 1;
        setError(true);
      } finally {
        inflight = false;
        schedule();
      }
    };
    runNow.current = () => void run();

    const onVisibility = () => {
      if (document.hidden) clear();
      else void run();
    };
    const onFocus = () => void run();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    if (hadInitial.current) schedule();
    else void run();

    return () => {
      cancelled = true;
      clear();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [intervalMs, enabled, resetKey]);

  const refresh = useCallback(() => runNow.current(), []);
  return { data, error, terminal, refresh };
}

function useClient(): RpcClient {
  return useMemo(() => createAnonBrowserClient() as unknown as RpcClient, []);
}

/** The live page: the guest's entry and its estimate, every 10 s. */
export function useQueueLive(opts: {
  slug: string;
  token: string;
  initialData?: LiveSnapshot | null;
  intervalMs?: number;
  /** False for a deactivated restaurant: no estimate is asked for. Default true. */
  estimate?: boolean;
}): PollResult<LiveSnapshot> {
  const client = useClient();
  const { slug, token, estimate = true } = opts;
  return usePoll(() => pollLive(client, slug, token, estimate), {
    resetKey: `${slug}/${token}/${estimate}`,
    intervalMs: opts.intervalMs ?? QUEUE_LIVE_POLL_MS,
    initialData: opts.initialData,
  });
}

/** The entrance screen, every 5 s. */
export function useQueueScreen(opts: {
  slug: string;
  initialData?: ScreenSnapshot | null;
  intervalMs?: number;
}): PollResult<ScreenSnapshot> {
  const client = useClient();
  const { slug } = opts;
  return usePoll(() => pollScreen(client, slug), {
    resetKey: slug,
    intervalMs: opts.intervalMs ?? QUEUE_SCREEN_POLL_MS,
    initialData: opts.initialData,
  });
}

/** The join page: groups, accepting and the estimate inputs, every 10 s. */
export function useQueueStatus(opts: {
  slug: string;
  initialData?: StatusSnapshot | null;
  intervalMs?: number;
}): PollResult<StatusSnapshot> {
  const client = useClient();
  const { slug } = opts;
  return usePoll(() => pollStatus(client, slug), {
    resetKey: slug,
    intervalMs: opts.intervalMs ?? QUEUE_STATUS_POLL_MS,
    initialData: opts.initialData,
  });
}
