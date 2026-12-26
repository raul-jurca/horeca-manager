"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { getRequestsSummaryAction } from "@/app/r/[tenant]/pos/requests/actions";
import { requestsCopy } from "@/lib/copy/requests";
import { onTenantChange } from "@/lib/realtime/channel";
import { useTenantChannel, type TenantChannelStatus } from "@/lib/realtime/use-tenant-channel";

/** How often the badge looks again when no signal came (a ready order on a page that has no orders channel). */
export const BADGE_REFRESH_MS = 60_000;

type Listener = { onChange: () => void; onSubscribed: () => void };
type LiveState = { open: number | null; status: TenantChannelStatus | null };

/*
 * A module-level store, not React context: `RequestsLive` is a renderless sibling in the /pos layout (the layout's
 * element tree stays flat), and the nav badge, the inbox screen and the table map read from it wherever they are.
 * One tab has one set of /pos pages, and one `RequestsLive` while any of them is open.
 */
let state: LiveState = { open: null, status: null };
const stateSubs = new Set<() => void>();
const signalSubs = new Set<Listener>();

function setState(patch: Partial<LiveState>) {
  const next = { ...state, ...patch };
  if (next.open === state.open && next.status === state.status) return;
  state = next;
  stateSubs.forEach((f) => f());
}
function subscribeState(f: () => void) {
  stateSubs.add(f);
  return () => void stateSubs.delete(f);
}

/** For tests: forget everything a previous test left. */
export function resetRequestsLive(): void {
  state = { open: null, status: null };
  stateSubs.clear();
  signalSubs.clear();
}

/**
 * The one subscriber to `tenant:<id>:requests` on a /pos page (spec 008 AC 24, 25). A client hands out one channel per
 * topic, so the nav badge, the inbox screen and the table map share this subscription (`useRequestsSignal`) instead of
 * opening their own. It also keeps the badge count: a read on every request signal, on (re)subscribe, on an `orders`
 * change announced by the page that owns that channel (`tenant-events`), when the tab is looked at again and every
 * minute. Renders nothing. Mount it only for a role and plan that may see the inbox.
 */
export function RequestsLive({ slug, tenantId }: { slug: string; tenantId: string }) {
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const res = await getRequestsSummaryAction(slug);
      if (id === requestId.current && res.ok) setState({ open: res.data.open });
    } catch {
      // keep the last count; the next signal, focus or tick tries again
    }
  }, [slug]);

  const status = useTenantChannel({
    tenantId,
    topic: "requests",
    onChange: () => {
      void refresh();
      signalSubs.forEach((l) => l.onChange());
    },
    onSubscribed: () => {
      void refresh();
      signalSubs.forEach((l) => l.onSubscribed());
    },
  });
  useEffect(() => setState({ status }), [status]);

  useEffect(() => {
    const off = onTenantChange("orders", () => void refresh());
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const tick = setInterval(onVisible, BADGE_REFRESH_MS);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      clearInterval(tick);
    };
  }, [refresh]);

  // leaving /pos: the next visit starts from nothing, never from another restaurant's count
  useEffect(() => () => setState({ open: null, status: null }), []);
  return null;
}

/**
 * A component's view of the requests signal. `onChange` runs on every broadcast (already debounced), `onSubscribed`
 * when the channel (re)subscribes: refetch in both. Without a `RequestsLive` it does nothing and the status is null.
 */
export function useRequestsSignal(handlers: {
  onChange: () => void;
  onSubscribed: () => void;
}): TenantChannelStatus | null {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    const l: Listener = {
      onChange: () => latest.current.onChange(),
      onSubscribed: () => latest.current.onSubscribed(),
    };
    signalSubs.add(l);
    return () => void signalSubs.delete(l);
  }, []);
  return useSyncExternalStore(
    subscribeState,
    () => state.status,
    () => null,
  );
}

/** Tell the badge the count the screen shows right now. */
export function useReportOpen(): (open: number) => void {
  return reportOpen;
}
function reportOpen(open: number) {
  setState({ open });
}

/** The number on the nav item (spec 008 AC 17): a count with an accessible name ("3 open"), never a dot; nothing at 0. */
export function RequestsNavBadge() {
  const open = useSyncExternalStore(
    subscribeState,
    () => state.open,
    () => null,
  );
  if (open === null || open <= 0) return null;
  return (
    <span
      data-testid="requests-badge"
      className="tn -mr-1 -ml-1 inline-flex min-h-5 min-w-5 items-center justify-center rounded-pill bg-brand px-1.5 text-label font-semibold text-on-brand"
    >
      <span aria-hidden="true">{open}</span>
      <span className="sr-only">{requestsCopy.badgeLabel(open)}</span>
    </span>
  );
}

// ---- the "Only my tables" switch ----------------------------------------------------------------------------

/**
 * "Only my tables" (spec 008 AC 21): off by default, remembered per device (this browser). Per user and restaurant, so
 * a shared tablet that another waiter signs in on starts from that waiter's own choice. For `useSyncExternalStore`.
 */
const EVENT = "hm-requests-only-mine-change";

const keyOf = (scope: string) => `hm-requests-only-mine:${scope}`;
/** Used when storage is blocked: the choice then lasts until the page is closed. */
const memory = new Map<string, boolean>();

export function readOnlyMine(scope: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(keyOf(scope)) === "1";
  } catch {
    return memory.get(scope) ?? false; // storage blocked
  }
}

export function writeOnlyMine(scope: string, on: boolean): void {
  memory.set(scope, on);
  try {
    if (on) window.localStorage.setItem(keyOf(scope), "1");
    else window.localStorage.removeItem(keyOf(scope));
  } catch {
    // storage blocked: `memory` holds it
  }
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeOnlyMine(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
