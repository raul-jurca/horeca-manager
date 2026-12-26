"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  assignRequest,
  finishRequest,
  getRequestsSnapshotAction,
  serveReadyOrder,
  takeRequest,
} from "@/app/r/[tenant]/pos/requests/actions";
import { AlertIcon, Badge, BellIcon, CheckIcon, EmptyState, Notice, Switch } from "@/components/ui";
import { requestsCopy } from "@/lib/copy/requests";
import {
  applyFilter,
  buildItems,
  firstItemKeyOfTable,
  inboxCounts,
  msUntilNextExpiry,
  visibleItems,
  type InboxItem,
} from "@/lib/domain/requests/inbox";
import { clockOffset, serverNow } from "@/lib/realtime/clock";
import { useTenantChannel, type TenantChannelStatus } from "@/lib/realtime/use-tenant-channel";
import { requestsError } from "@/lib/requests/errors";
import type { RequestsActionResult, RequestsSnapshot } from "@/lib/requests/types";
import { HandOffDialog } from "./HandOffDialog";
import { RecentList } from "./RecentList";
import { RequestRow, type RowAction } from "./RequestRow";
import {
  readOnlyMine,
  subscribeOnlyMine,
  useReportOpen,
  useRequestsSignal,
  writeOnlyMine,
} from "./RequestsLive";

const copy = requestsCopy;

/** Ages ("2 min ago") are redrawn this often; an expiry redraws at its own time. */
export const TICK_MS = 30_000;

type HandOff = { requestId: string; version: number; tableLabel: string };

/**
 * `/pos/requests`, the "To resolve" inbox (spec 008 AC 17 to 25). The server renders the first list; after that it
 * reloads through `getRequestsSnapshotAction` when `:requests` or `:orders` report a change, when either channel
 * (re)subscribes, when the tab is looked at again (the fallback if Realtime is down) and after every write. Rows
 * past their `expires_at` are hidden on a timer, because nothing is broadcast when a request expires. Writes run one
 * at a time.
 */
export function RequestsScreen({
  slug,
  initial,
  tablesHref,
  focusTableId,
}: {
  slug: string;
  initial: RequestsSnapshot;
  /** Base URL of the order screens, e.g. `/r/bistro/pos/tables`. */
  tablesHref: string;
  /** A table the map's "Calling" marker sent us to: its row is scrolled into view. */
  focusTableId: string | null;
}) {
  const router = useRouter();
  const [snap, setSnap] = useState(initial);
  const [offset, setOffset] = useState(() => clockOffset(initial.inbox.now, Date.now()));
  // null until mounted: the first render and the server's use the database clock, so they match
  const [clock, setClock] = useState<number | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState<{ key: string; action: RowAction } | null>(null);
  const [handOff, setHandOff] = useState<HandOff | null>(null);
  const [handOffError, setHandOffError] = useState<string | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const busyRef = useRef(false);
  const requestId = useRef(0);
  const reportOpen = useReportOpen();

  const scope = `${snap.tenantId}:${snap.userId}`;
  const onlyMine = useSyncExternalStore(
    subscribeOnlyMine,
    () => readOnlyMine(scope),
    () => false,
  );

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    let res: RequestsActionResult<RequestsSnapshot>;
    try {
      res = await getRequestsSnapshotAction(slug);
    } catch {
      if (id === requestId.current) setLoadFailed(true);
      return;
    }
    if (id !== requestId.current) return; // a newer reload is in flight or done
    if (!res.ok) {
      setLoadFailed(true);
      return;
    }
    setSnap(res.data);
    setOffset(clockOffset(res.data.inbox.now, Date.now()));
    setClock(Date.now());
    setLoadFailed(false);
    // a dialog about a request that a colleague just finished has nothing to act on
    setHandOff((h) => (h && !res.data.inbox.requests.some((r) => r.id === h.requestId) ? null : h));
  }, [slug]);

  const requestsStatus = useRequestsSignal({
    onChange: () => void reload(),
    onSubscribed: () => void reload(),
  });
  const ordersStatus = useTenantChannel({
    tenantId: snap.tenantId,
    topic: "orders",
    onChange: () => void reload(),
    onSubscribed: () => void reload(),
  });
  const status = combine(requestsStatus, ordersStatus);

  // Fallback when Realtime is down or the tablet slept: refresh as soon as the screen is looked at again.
  useEffect(() => {
    let last = 0;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - last < 1000) return; // focus and visibilitychange usually fire together
      last = Date.now();
      void reload();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [reload]);

  const allItems = useMemo(() => buildItems(snap.inbox), [snap.inbox]);
  const nowMs = clock === null ? Date.parse(snap.inbox.now) : serverNow(offset, clock);
  const visible = useMemo(() => visibleItems(allItems, nowMs), [allItems, nowMs]);
  const shown = useMemo(
    () => applyFilter(visible, { onlyMine, userId: snap.userId }),
    [visible, onlyMine, snap.userId],
  );
  const counts = inboxCounts(visible, snap.inbox.resolved_today, snap.userId);

  // The clock: one timeout to the next expiry or the next age redraw, whichever is first.
  useEffect(() => {
    const wait = Math.min(msUntilNextExpiry(allItems, nowMs) ?? TICK_MS, TICK_MS);
    const t = setTimeout(() => setClock(Date.now()), wait + 25);
    return () => clearTimeout(t);
  }, [allItems, nowMs]);

  useEffect(() => reportOpen(counts.open), [reportOpen, counts.open]);

  // The map's marker sends us here with ?table=<id>: scroll that table's first row into view, once.
  useEffect(() => {
    if (!focusTableId) return;
    const key = firstItemKeyOfTable(buildItems(initial.inbox), focusTableId);
    if (!key) return;
    const t = setTimeout(() => {
      setFocusedKey(key);
      document
        .querySelector(`[data-key="${CSS.escape(key)}"]`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 0);
    return () => clearTimeout(t);
  }, [focusTableId, initial.inbox]);

  const names = useMemo(
    () => new Map(snap.inbox.colleagues.map((c) => [c.user_id, c.display_name])),
    [snap.inbox.colleagues],
  );

  /** One write at a time; reload after it, success or not. Returns the result. */
  async function perform<T>(
    key: string,
    action: RowAction,
    op: () => Promise<RequestsActionResult<T>>,
  ): Promise<RequestsActionResult<T>> {
    if (busyRef.current) return { ok: false, error: requestsError("internal", null) };
    busyRef.current = true;
    setPending({ key, action });
    setProblem(null);
    let res: RequestsActionResult<T>;
    try {
      res = await op();
    } catch {
      res = { ok: false, error: requestsError("internal") };
    }
    try {
      await reload();
    } finally {
      busyRef.current = false;
      setPending(null);
    }
    return res;
  }

  async function onAction(action: RowAction, item: InboxItem) {
    if (item.type === "request") {
      const r = item.request;
      if (action === "handoff") {
        setHandOffError(null);
        setHandOff({ requestId: r.id, version: r.version, tableLabel: r.table_label });
        return;
      }
      if (action === "take") {
        const res = await perform(item.key, action, () => takeRequest(slug, { id: r.id }));
        if (!res.ok) setProblem(res.error.message);
        return;
      }
      if (action === "done") {
        const res = await perform(item.key, action, () =>
          finishRequest(slug, { id: r.id, version: r.version }),
        );
        if (!res.ok) setProblem(res.error.message);
        return;
      }
      if (action === "openBill") {
        // claims an open request for me; if a colleague was first the bill still opens
        if (r.status === "open") {
          const res = await perform(item.key, action, () => takeRequest(slug, { id: r.id }));
          if (!res.ok && res.error.code !== "already_taken") {
            setProblem(res.error.message);
            return;
          }
        }
        router.push(`${tablesHref}/${r.table_id}/bill`);
      }
      return;
    }
    if (action === "serve") {
      const res = await perform(item.key, action, () =>
        serveReadyOrder(slug, { order_id: item.order.order_id }),
      );
      if (!res.ok) setProblem(res.error.message);
    }
  }

  async function chooseColleague(assignee: string) {
    if (!handOff) return;
    setHandOffError(null);
    const res = await perform(`request:${handOff.requestId}`, "handoff", () =>
      assignRequest(slug, { id: handOff.requestId, assignee, version: handOff.version }),
    );
    if (res.ok) setHandOff(null);
    else if (res.error.code === "stale_version") {
      // someone changed the request while the dialog was open: show the row as it is now
      setHandOff(null);
      setProblem(res.error.message);
    } else setHandOffError(res.error.message);
  }

  const listed = shown.length;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-2 text-title font-semibold text-ink">{copy.title}</h1>
        <p
          data-testid="open-count"
          className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-ink px-4 text-body font-medium text-canvas"
        >
          {copy.open} <span className="tn font-semibold">{counts.open}</span>
        </p>
        <p
          data-testid="resolved-count"
          className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-body font-medium text-ink"
        >
          {copy.resolvedToday} <span className="tn font-semibold">{counts.resolvedToday}</span>
        </p>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <Switch
            id="requests-only-mine"
            label={copy.onlyMineCount(counts.mine)}
            checked={onlyMine}
            onChange={(e) => writeOnlyMine(scope, e.currentTarget.checked)}
          />
          <div role="status">
            {status === "live" ? (
              <Badge tone="success" icon={<CheckIcon size={14} />}>
                {copy.live}
              </Badge>
            ) : (
              <Badge tone="warning" icon={<AlertIcon size={14} />}>
                {status === "connecting" ? copy.connecting : copy.offline}
              </Badge>
            )}
          </div>
        </div>
      </div>

      {problem ? <Notice tone="danger">{problem}</Notice> : null}
      {loadFailed ? <Notice tone="warning">{copy.loadFailed}</Notice> : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-label={copy.listLabel} className="flex flex-col gap-3">
          {listed === 0 ? (
            onlyMine && counts.open > 0 ? (
              <EmptyState
                icon={<BellIcon size={28} />}
                title={copy.emptyMineTitle}
                text={copy.emptyMineText}
                as="p"
              />
            ) : (
              <EmptyState
                icon={<BellIcon size={28} />}
                title={copy.emptyTitle}
                text={copy.emptyText}
                as="p"
              />
            )
          ) : (
            <ul className="flex flex-col gap-3">
              {shown.map((item) => (
                <RequestRow
                  key={item.key}
                  item={item}
                  nowMs={nowMs}
                  userId={snap.userId}
                  format={snap.format}
                  tablesHref={tablesHref}
                  handedToName={
                    item.type === "request" && item.request.assigned_to
                      ? (names.get(item.request.assigned_to) ?? null)
                      : null
                  }
                  pending={pending?.key === item.key ? pending.action : null}
                  disabled={pending !== null}
                  focused={item.key === focusedKey}
                  onAction={(a, i) => void onAction(a, i)}
                />
              ))}
            </ul>
          )}
          <p className="text-body-sm text-ink-muted">{copy.footnote}</p>
        </section>
        <RecentList recent={snap.inbox.recent} timezone={snap.timezone} />
      </div>

      <p className="sr-only" role="status">
        {requestsCopy.badgeLabel(counts.open)}
      </p>

      {handOff ? (
        <HandOffDialog
          tableLabel={handOff.tableLabel}
          colleagues={snap.inbox.colleagues}
          userId={snap.userId}
          pending={pending !== null}
          error={handOffError}
          onChoose={(id) => void chooseColleague(id)}
          onClose={() => setHandOff(null)}
        />
      ) : null}
    </div>
  );
}

/** Live only when every channel the screen listens to is; a missing one (no provider) is ignored. */
function combine(a: TenantChannelStatus | null, b: TenantChannelStatus): TenantChannelStatus {
  const all = [a, b].filter((s): s is TenantChannelStatus => s !== null);
  if (all.includes("offline")) return "offline";
  if (all.includes("connecting")) return "connecting";
  return "live";
}
