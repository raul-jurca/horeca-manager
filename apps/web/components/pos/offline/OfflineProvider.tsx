"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { pwaCopy } from "@/lib/copy/pwa";
import { notifyQueueChanged, onQueueChanged } from "@/lib/offline/channel";
import { browserStore } from "@/lib/offline/idb-store";
import {
  addToOtherOrder,
  dependentsOf,
  discardItem,
  dropQueuedAdd,
  enqueue as enqueueItem,
  patchQueuedAdd,
  retryItem,
} from "@/lib/offline/queue";
import { replayLockName, replayQueue } from "@/lib/offline/replay";
import { checkBrowserSession } from "@/lib/offline/session";
import {
  REPLAY_INTERVAL_MS,
  type NewQueueItem,
  type QueueItem,
  type QueueScope,
  type QueueStore,
} from "@/lib/offline/types";

/**
 * The POS's offline order queue as the screens see it (spec 007 AC 30 to 35, ADR 0023). One provider per POS layout:
 * it reads the stored queue of this user at this restaurant, tracks whether the device can reach the server, and runs
 * the replay (on the `online` event, then every 15 seconds while items remain). Screens call `shouldQueue` before a
 * write and `enqueue` instead when it says so.
 */
export type OfflineApi = {
  /** A provider is mounted and the browser has IndexedDB. */
  enabled: boolean;
  /** `navigator.onLine`, and no POS Server Action has failed with a network error since. */
  online: boolean;
  items: readonly QueueItem[];
  /** The latest items, synchronously: a queued write that awaits `enqueue` sees its own item. */
  getItems: () => readonly QueueItem[];
  replaying: boolean;
  /** The session expired or another user is signed in: the replay is paused, the items are kept. */
  signedOut: boolean;
  /** Counts replays that sent something; screens reload their data when it changes. */
  replayedAt: number;
  loginHref: string;
  shouldQueue: (tableId: string) => boolean;
  enqueue: (item: NewQueueItem) => Promise<{ ok: true } | { ok: false; message: string }>;
  patchAdd: (key: string, patch: { quantity?: number; note?: string | null }) => Promise<boolean>;
  dropAdd: (key: string) => Promise<boolean>;
  retry: (key: string) => Promise<void>;
  discard: (key: string) => Promise<number>;
  addToThatOrder: (key: string) => Promise<boolean>;
  /** How many items a discard of this one removes (an open item takes its dependants). */
  discardCount: (key: string) => number;
  reportNetworkFailure: () => void;
};

export const DISABLED_OFFLINE: OfflineApi = {
  enabled: false,
  online: true,
  items: [],
  getItems: () => [],
  replaying: false,
  signedOut: false,
  replayedAt: 0,
  loginHref: "/",
  shouldQueue: () => false,
  enqueue: async () => ({ ok: false, message: pwaCopy.offline.unavailable }),
  patchAdd: async () => false,
  dropAdd: async () => false,
  retry: async () => {},
  discard: async () => 0,
  addToThatOrder: async () => false,
  discardCount: () => 0,
  reportNetworkFailure: () => {},
};

/**
 * The API reaches the screens through a module-level store, not through a React provider that wraps the page: a client
 * component with `children` at the root of the POS layout delayed the reveal of the page's streamed content by about
 * 250 ms (the loading skeleton and the page showed together, and the map e2e specs caught it). `OfflineController`
 * renders nothing and publishes here; `useOffline` reads it. Tests give a value through `OfflineContext` instead.
 */
let published: OfflineApi = DISABLED_OFFLINE;
const listeners = new Set<() => void>();
function publish(next: OfflineApi) {
  published = next;
  for (const l of listeners) l();
}
function subscribeStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const OfflineContext = createContext<OfflineApi | null>(null);

function subscribeOnline(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** The queue API; where no controller is mounted (other areas, most tests) it is a disabled one that never queues. */
export function useOffline(): OfflineApi {
  const given = useContext(OfflineContext);
  const live = useSyncExternalStore(
    subscribeStore,
    () => published,
    () => DISABLED_OFFLINE,
  );
  return given ?? live;
}

type ControllerProps = { slug: string; tenantId: string; userId: string; loginHref: string };

/** Mount it once in the POS layout, beside the page (never around it). Renders nothing. */
export function OfflineController({ slug, tenantId, userId, loginHref }: ControllerProps) {
  const scope = useMemo<QueueScope>(() => ({ tenantId, userId }), [tenantId, userId]);
  // IndexedDB exists only in the browser (null while rendering on the server); the markup never depends on it.
  const [store] = useState<QueueStore | null>(() => browserStore());
  const [items, setItems] = useState<QueueItem[]>([]);
  const itemsRef = useRef<QueueItem[]>([]);
  const navOnline = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const [netFailed, setNetFailed] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [replayedAt, setReplayedAt] = useState(0);
  const running = useRef(false);

  const refresh = useCallback(async () => {
    if (!store) return;
    try {
      const list = await store.list(scope);
      itemsRef.current = list;
      setItems(list);
    } catch {
      // a failing store leaves the last known list on screen
    }
  }, [store, scope]);

  const changed = useCallback(async () => {
    await refresh();
    notifyQueueChanged(scope);
  }, [refresh, scope]);

  useEffect(() => {
    let live = true;
    store
      ?.list(scope)
      .then((list) => {
        if (!live) return;
        itemsRef.current = list;
        setItems(list);
      })
      .catch(() => {});
    const stop = onQueueChanged(scope, () => void refresh());
    return () => {
      live = false;
      stop();
    };
  }, [store, scope, refresh]);

  const checkSession = useCallback(() => checkBrowserSession(userId), [userId]);

  const runReplay = useCallback(async () => {
    if (!store || running.current || !navigator.onLine) return;
    if (!itemsRef.current.some((i) => i.state === "pending")) return;
    running.current = true;
    setReplaying(true);
    try {
      // Loaded when a replay starts, so a screen that never replays (and its tests) does not pull in the actions.
      const { posOps } = await import("@/lib/offline/pos-ops");
      const out = await replayQueue(
        { store, scope, slug, ops: posOps, now: Date.now, checkSession },
        typeof navigator !== "undefined" && "locks" in navigator ? navigator.locks : null,
      );
      setNetFailed(out.status === "offline");
      setSignedOut(out.status === "signed_out");
      if (out.sent > 0) setReplayedAt((n) => n + 1);
    } catch {
      // the store failed mid-run: the next tick tries again
    } finally {
      running.current = false;
      setReplaying(false);
      await changed();
    }
  }, [store, scope, slug, checkSession, changed]);

  const pending = items.some((i) => i.state === "pending");
  useEffect(() => {
    if (!pending) return;
    const first = setTimeout(() => void runReplay(), 0);
    const id = setInterval(() => void runReplay(), REPLAY_INTERVAL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [pending, runReplay]);

  // The `online` event starts a replay at once (the 15-second tick would be late), and clears a network failure.
  useEffect(() => {
    const up = () => {
      setNetFailed(false);
      void runReplay();
    };
    window.addEventListener("online", up);
    return () => window.removeEventListener("online", up);
  }, [runReplay]);

  const online = navOnline && !netFailed;
  const onlineRef = useRef(online);
  useEffect(() => {
    onlineRef.current = online;
  }, [online]);

  // Changes to stored items happen only while no replay holds the lock, in this tab or any other: a replay writes back
  // items it read earlier, and would undo a quantity changed meanwhile. A busy lock is "try again in a moment".
  const exclusive = useCallback(
    async <T,>(work: () => Promise<T>, busy: T): Promise<T> => {
      if (running.current) return busy;
      const locks =
        typeof navigator !== "undefined" && "locks" in navigator ? navigator.locks : null;
      if (!locks) return work();
      return locks.request(replayLockName(scope), { ifAvailable: true }, (lock) =>
        lock ? work() : Promise.resolve(busy),
      );
    },
    [scope],
  );

  const api = useMemo<OfflineApi>(
    () => ({
      enabled: store !== null,
      online,
      items,
      getItems: () => itemsRef.current,
      replaying,
      signedOut,
      replayedAt,
      loginHref,
      shouldQueue: (tableId) =>
        store !== null &&
        (!onlineRef.current || itemsRef.current.some((i) => i.tableId === tableId)),
      async enqueue(item) {
        if (!store) return { ok: false, message: pwaCopy.offline.unavailable };
        try {
          const res = await enqueueItem(store, scope, item, Date.now());
          if (!res.ok) return { ok: false, message: pwaCopy.offline.full };
          await changed();
          return { ok: true };
        } catch {
          return { ok: false, message: pwaCopy.offline.saveFailed };
        }
      },
      async patchAdd(key, patch) {
        if (!store) return false;
        const done = await exclusive(() => patchQueuedAdd(store, scope, key, patch), false);
        await changed();
        return done;
      },
      async dropAdd(key) {
        if (!store) return false;
        const done = await exclusive(() => dropQueuedAdd(store, scope, key), false);
        await changed();
        return done;
      },
      async retry(key) {
        if (!store) return;
        await exclusive(() => retryItem(store, scope, key, Date.now()), undefined);
        await changed();
        void runReplay();
      },
      async discard(key) {
        if (!store) return 0;
        const n = await exclusive(() => discardItem(store, scope, key), 0);
        await changed();
        void runReplay();
        return n;
      },
      async addToThatOrder(key) {
        if (!store) return false;
        const done = await exclusive(() => addToOtherOrder(store, scope, key), false);
        await changed();
        void runReplay();
        return done;
      },
      discardCount: (key) => {
        const item = itemsRef.current.find((i) => i.key === key);
        if (!item) return 0;
        return item.action === "openOrder" ? 1 + dependentsOf(itemsRef.current, item).length : 1;
      },
      reportNetworkFailure: () => setNetFailed(true),
    }),
    [
      store,
      online,
      items,
      replaying,
      signedOut,
      replayedAt,
      loginHref,
      scope,
      changed,
      runReplay,
      exclusive,
    ],
  );

  useEffect(() => {
    publish(api);
  }, [api]);
  useEffect(() => () => publish(DISABLED_OFFLINE), []);

  return null;
}

/** The controller with children after it: for tests and small trees; the layout uses `OfflineController`. */
export function OfflineProvider({ children, ...props }: ControllerProps & { children: ReactNode }) {
  return (
    <>
      <OfflineController {...props} />
      {children}
    </>
  );
}
