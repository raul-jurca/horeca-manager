"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createAnonBrowserClient } from "@/lib/supabase/anon-browser";
import { clearStoredEntry, readStoredEntry } from "./guest-storage";
import { QueuePollError, pollLive, type RpcClient } from "./poll-fetch";

const noSubscribe = () => () => {};

/**
 * The join page's check for a guest who already has a place (spec 005 AC 3): when this browser remembers a link
 * for this restaurant, ask the live poll once. A waiting or called entry means "go to its live page"
 * (`onActive(token)`); a final state or an unknown link clears the key. A network error keeps the key and the
 * join form stays usable. `enabled` is false once the form itself is leaving for a new entry. Returns true
 * while that one check runs.
 */
export function useStoredEntryCheck(
  slug: string,
  onActive: (token: string) => void,
  enabled = true,
): boolean {
  const stored = useSyncExternalStore(
    noSubscribe,
    () => readStoredEntry(slug)?.token ?? null,
    () => null,
  );
  const [checked, setChecked] = useState<string | null>(null);
  const client = useMemo(() => createAnonBrowserClient() as unknown as RpcClient, []);

  useEffect(() => {
    if (!stored || !enabled) return;
    let cancelled = false;
    pollLive(client, slug, stored)
      .then(({ live }) => {
        if (cancelled) return;
        if (live.status === "waiting" || live.status === "called") {
          onActive(stored);
          return; // keep "checking" until the navigation lands
        }
        clearStoredEntry(slug, stored);
        setChecked(stored);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        if (e instanceof QueuePollError && e.error.code === "not_found") {
          clearStoredEntry(slug, stored);
        }
        setChecked(stored);
      });
    return () => {
      cancelled = true;
    };
  }, [client, slug, stored, onActive, enabled]);

  return stored !== null && checked !== stored;
}
