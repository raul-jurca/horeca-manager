"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getPosSnapshotAction } from "@/app/r/[tenant]/pos/actions";
import { getReservedBadgesAction } from "@/app/r/[tenant]/pos/reservations/actions";
import { reservedTimes } from "@/lib/domain/reservations/staff-view";
import type { RequestsSummary } from "@/lib/requests/types";
import { ReservedBadgeSync } from "./ReservedBadgeSync";
import { AlertIcon, Badge, CheckIcon, EmptyState, Notice, cn } from "@/components/ui";
import { formatElapsed } from "@/lib/format/duration";
import { posCopy } from "@/lib/copy/pos";
import { isNetworkError } from "@/lib/offline/network";
import { withOpening } from "@/lib/offline/overlay";
import { orderRefOf } from "@/lib/offline/queue";
import { clockOffset, elapsedSince } from "@/lib/realtime/clock";
import { useTablesChannel } from "@/lib/realtime/use-tables-channel";
import { useTenantChannel } from "@/lib/realtime/use-tenant-channel";
import type { PosMapTable, PosSnapshot } from "@/lib/pos/types";
import { useOffline } from "./offline/OfflineProvider";
import { TableSummary } from "./TableSummary";
import { AreaCanvas } from "./AreaCanvas";
import { stateOfMapTable } from "./table-view";
import { useCallingTables } from "./use-calling-tables";
import { useNow } from "./use-now";

/**
 * The live table map. The server renders the first snapshot; after that it reloads a snapshot
 * through `getPosSnapshotAction` whenever the Realtime channel (re)subscribes or reports a change.
 * Each area is drawn from its data by `AreaCanvas` (shapes, sizes, positions and scenery in grid
 * units, scaled to the viewport, panning when it does not fit at 44 px per unit).
 */
export function TableMap({
  slug,
  initial,
  tablesHref,
  readOnly = false,
  reservations,
  requests,
}: {
  slug: string;
  initial: PosSnapshot;
  /** Tenant-aware base URL of the order screens, e.g. `/r/bistro/pos/tables`. */
  tablesHref: string;
  readOnly?: boolean;
  /** The "Reserved 20:30" badges (table id -> time), kept live. Undefined without the reservations feature. */
  reservations?: { initial: Readonly<Record<string, string>>; timezone: string };
  /**
   * Spec 008 AC 26: the "Calling" markers. `initial` is the page's read; `href` is the inbox URL (the marker adds
   * `?table=<id>`). Undefined for a role or plan without the inbox.
   */
  requests?: { initial: RequestsSummary; href: string };
}) {
  const offline = useOffline();
  const offlineRef = useRef(offline);
  useEffect(() => {
    offlineRef.current = offline;
  });
  const [fetched, setSnapshot] = useState(initial);
  // Free tables with a queued open item show as "Opening…" (spec 007 AC 33).
  const snapshot = useMemo(() => withOpening(fetched, offline.items), [fetched, offline.items]);
  const [offset, setOffset] = useState(() => clockOffset(initial.serverTime, Date.now()));
  const [error, setError] = useState<string | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [reservedAt, setReservedAt] = useState(reservations?.initial);
  const [areaId, setAreaId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const now = useNow();
  const callingIds = useCallingTables(slug, requests?.initial ?? null);
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    let res: Awaited<ReturnType<typeof getPosSnapshotAction>>;
    try {
      res = await getPosSnapshotAction(slug);
    } catch (e) {
      // The network failing is "offline" (the banner says so), not an error of the map: it keeps what it shows.
      if (isNetworkError(e)) offlineRef.current.reportNetworkFailure();
      else if (id === requestId.current) setError(posCopy.genericError);
      return;
    }
    if (id !== requestId.current) return; // a newer reload is in flight or done
    if (res.ok) {
      setSnapshot(res.data);
      setOffset(clockOffset(res.data.serverTime, Date.now()));
      setError(null);
    } else {
      setError(res.error.message);
    }
  }, [slug]);

  // A change replay sent: the map shows the server's data again.
  const replayedAt = offline.replayedAt;
  useEffect(() => {
    if (replayedAt === 0) return;
    const t = setTimeout(() => void reload(), 0);
    return () => clearTimeout(t);
  }, [replayedAt, reload]);

  // Offline, on a free table (spec 007 AC 31): the open item is queued; the order screen can't load without a connection.
  async function openOffline(table: PosMapTable) {
    const key = crypto.randomUUID();
    const res = await offline.enqueue({
      key,
      action: "openOrder",
      input: { table_id: table.id, guest_count: Math.min(table.seats, 99) },
      tableId: table.id,
      tableLabel: table.label,
      orderRef: orderRefOf.key(key),
    });
    setQueueError(res.ok ? null : res.message);
  }

  const status = useTenantChannel({
    tenantId: snapshot.tenantId,
    onChange: reload,
    onSubscribed: reload,
  });
  // A save in /manage/tables (spec 006 AC 18): redraw the map without a reload of the page.
  useTablesChannel(snapshot.tenantId, () => void reload(), { onSubscribed: () => void reload() });

  const reloadBadges = useCallback(async () => {
    if (!reservations) return;
    try {
      const badges = await getReservedBadgesAction(slug);
      setReservedAt(reservedTimes(badges, reservations.timezone));
    } catch {
      // keep the badges on screen; the next change or tick retries
    }
  }, [slug, reservations]);

  const area = snapshot.areas.find((a) => a.id === areaId) ?? snapshot.areas[0];
  const selected = useMemo(() => {
    for (const a of snapshot.areas) {
      const t = a.tables.find((x) => x.id === selectedId);
      if (t) return t;
    }
    return null;
  }, [snapshot, selectedId]);

  const elapsedLabel = (t: PosMapTable): string | null =>
    t.order && now > 0 ? formatElapsed(elapsedSince(t.order.opened_at, offset, now)) : null;

  const tableCount = snapshot.areas.reduce((n, a) => n + a.tables.length, 0);

  return (
    <div className={cn("flex flex-col gap-3", selected && "pb-48 lg:pb-0")}>
      {reservations ? (
        <ReservedBadgeSync tenantId={snapshot.tenantId} onRefresh={reloadBadges} />
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-2 text-title font-semibold text-ink">{posCopy.title}</h1>
        {snapshot.areas.length > 1 ? (
          <div role="group" aria-label={posCopy.areasLabel} className="flex flex-wrap gap-2">
            {snapshot.areas.map((a) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={a.id === area?.id}
                onClick={() => setAreaId(a.id)}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-pill border px-4 text-body font-medium focus-ring",
                  a.id === area?.id
                    ? "border-ink bg-ink text-canvas"
                    : "border-line-strong bg-surface text-ink hover:bg-surface-sunken",
                )}
              >
                {a.name}
              </button>
            ))}
          </div>
        ) : null}
        <div className="ml-auto" role="status">
          {status === "live" ? (
            <Badge tone="success" icon={<CheckIcon size={14} />}>
              {posCopy.live}
            </Badge>
          ) : (
            <Badge tone="warning" icon={<AlertIcon size={14} />}>
              {status === "connecting" ? posCopy.connecting : posCopy.offline}
            </Badge>
          )}
        </div>
      </div>

      {error ? <Notice tone="danger">{error}</Notice> : null}
      {queueError ? <Notice tone="danger">{queueError}</Notice> : null}

      {tableCount === 0 ? (
        <EmptyState title={posCopy.noTablesTitle} text={posCopy.noTablesBody} as="p" />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section aria-label={area ? posCopy.areaTables(area.name) : posCopy.tablesFallback}>
            {area && area.tables.length > 0 ? (
              <AreaCanvas
                area={area}
                selectedId={selectedId}
                onSelect={setSelectedId}
                elapsedLabel={elapsedLabel}
                reservedAt={reservedAt}
                calling={
                  requests
                    ? {
                        ids: callingIds,
                        href: (id) => `${requests.href}?table=${encodeURIComponent(id)}`,
                      }
                    : undefined
                }
              />
            ) : (
              <EmptyState title={posCopy.noTablesInArea} as="p" />
            )}
          </section>
          <TableSummary
            table={selected}
            state={selected ? stateOfMapTable(selected) : null}
            elapsed={selected ? elapsedLabel(selected) : null}
            orderHref={selected ? `${tablesHref}/${selected.id}` : null}
            readOnly={readOnly}
            connected={offline.online || !offline.enabled}
            onOpenOffline={selected ? () => void openOffline(selected) : undefined}
            reservedAt={selected ? (reservedAt?.[selected.id] ?? null) : null}
            onClose={() => setSelectedId(null)}
          />
        </div>
      )}
    </div>
  );
}
