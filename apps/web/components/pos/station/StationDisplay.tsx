"use client";

import Link from "next/link";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import type { Station, TenantRole } from "@repo/shared";
import {
  bumpTicket,
  getStationSnapshotAction,
  setTicketStatus,
  unbumpTicket,
} from "@/app/r/[tenant]/pos/station-actions";
import { setLineStatus } from "@/app/r/[tenant]/pos/actions";
import { AlertIcon, Badge, Button, CheckIcon, EmptyState, GridIcon, Notice } from "@/components/ui";
import { STATION_COPY, stationSummaryText } from "@/lib/copy/pos";
import {
  activeTickets,
  recallTickets,
  summarizeStation,
  ticketKey,
  ticketsByColumn,
  TICKET_COLUMNS,
  type Ticket,
  type TicketLine,
} from "@/lib/domain/tickets";
import type { StationSnapshot } from "@/lib/pos/get-station-snapshot";
import type { PosActionResult } from "@/lib/pos/types";
import { clockOffset, serverNow } from "@/lib/realtime/clock";
import { useTenantChannel } from "@/lib/realtime/use-tenant-channel";
import { useNow } from "../use-now";
import { RecallList } from "./RecallList";
import { TicketCard, type TicketAction, type TicketHandlers } from "./TicketCard";

/**
 * The live kitchen or bar display. The server renders the first snapshot; afterwards the whole
 * snapshot is reloaded through `getStationSnapshotAction` whenever the tenant channel
 * (re)subscribes or broadcasts a change (AC 20). Each button calls a Server Action and then
 * reloads, so the screen never trusts its own guess of the new state.
 */
export function StationDisplay({
  slug,
  station,
  initial,
  role,
  readOnly,
  mapHref,
}: {
  slug: string;
  station: Station;
  initial: StationSnapshot;
  role: TenantRole;
  /** The host sees the tickets but gets no write control (AC 11). */
  readOnly: boolean;
  /** null for a role without the table map (kitchen): no link back. */
  mapHref: string | null;
}) {
  const [snapshot, setSnapshot] = useState(initial);
  const [offset, setOffset] = useState(() => clockOffset(initial.serverTime, Date.now()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<{ key: string; action: TicketAction } | null>(null);
  const busyKey = busy?.key ?? null;
  const [recallOpen, setRecallOpen] = useState(false);
  const clientNow = useNow();
  const requestId = useRef(0);
  const recallId = useId();

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    let res: PosActionResult<StationSnapshot>;
    try {
      res = await getStationSnapshotAction(slug, station);
    } catch {
      if (id === requestId.current) setError(STATION_COPY.refreshFailed);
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
  }, [slug, station]);

  const status = useTenantChannel({
    tenantId: snapshot.tenantId,
    onChange: reload,
    onSubscribed: reload,
  });

  // Before hydration (`useNow` is 0) the minutes come from the snapshot's own server time.
  const now = clientNow > 0 ? serverNow(offset, clientNow) : Date.parse(snapshot.serverTime);

  const active = useMemo(() => activeTickets(snapshot.tickets), [snapshot.tickets]);
  const columns = useMemo(() => ticketsByColumn(active), [active]);
  const summary = summarizeStation(snapshot.tickets, now);
  const recall = recallTickets(snapshot.tickets, now, snapshot.timeZone);

  // Run a write, then reload. A repeated "Start" fails with `invalid_transition`: the work is
  // already done, so it is not an error for the cook.
  const run = useCallback(
    async (key: string, action: TicketAction, call: () => Promise<PosActionResult<unknown>>) => {
      setBusy({ key, action });
      let failure: string | null = null;
      try {
        const res = await call();
        if (!res.ok && res.error.code !== "invalid_transition") failure = res.error.message;
      } catch {
        failure = STATION_COPY.somethingWrong;
      }
      try {
        await reload();
      } finally {
        // After the reload, which clears the error of an earlier refresh.
        if (failure) setError(failure);
        setBusy(null);
      }
    },
    [reload],
  );

  const key = (t: Ticket) => ({
    order_id: t.order_id,
    send_batch: t.send_batch,
    station: t.station,
  });
  const handlers: TicketHandlers = {
    onStart: (t) =>
      void run(t.key, "start", () => setTicketStatus(slug, { ...key(t), status: "preparing" })),
    onReady: (t) =>
      void run(t.key, "ready", () => setTicketStatus(slug, { ...key(t), status: "ready" })),
    onHandOver: (t) => void run(t.key, "handOver", () => bumpTicket(slug, key(t))),
    onLineStart: (l: TicketLine) =>
      void run(ticketKey({ ...l, send_batch: l.send_batch ?? 0 }), "line", () =>
        setLineStatus(slug, { line_id: l.id, status: "preparing" }),
      ),
    onLineReady: (l: TicketLine) =>
      void run(ticketKey({ ...l, send_batch: l.send_batch ?? 0 }), "line", () =>
        setLineStatus(slug, { line_id: l.id, status: "ready" }),
      ),
  };
  const onUnbump = (t: Ticket) => void run(t.key, "unbump", () => unbumpTicket(slug, key(t)));

  const title = STATION_COPY.title[station];
  return (
    <section className="flex flex-col gap-4" aria-label={STATION_COPY.stationRegion(title)}>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-display-lg font-semibold text-ink">{title}</h1>
        <p aria-live="off" data-testid="station-summary" className="text-heading text-ink-muted tn">
          {stationSummaryText(summary)}
        </p>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {readOnly ? <Badge tone="info">{STATION_COPY.viewOnly}</Badge> : null}
          <div role="status">
            {status === "live" ? (
              <Badge tone="success" icon={<CheckIcon size={14} />}>
                {STATION_COPY.live}
              </Badge>
            ) : (
              <Badge tone="warning" icon={<AlertIcon size={14} />}>
                {status === "connecting" ? STATION_COPY.connecting : STATION_COPY.offline}
              </Badge>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            aria-expanded={recallOpen}
            aria-controls={recallId}
            onClick={() => setRecallOpen((o) => !o)}
          >
            {STATION_COPY.recallCount(recall.length)}
          </Button>
          {mapHref ? (
            <Link
              href={mapHref}
              className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-body-sm font-medium text-ink focus-ring hover:bg-surface-sunken"
            >
              <GridIcon size={18} />
              {STATION_COPY.backToMap}
            </Link>
          ) : null}
        </div>
      </div>

      {error ? <Notice tone="danger">{error}</Notice> : null}

      {recallOpen ? (
        <RecallList
          id={recallId}
          tickets={recall}
          timeZone={snapshot.timeZone}
          readOnly={readOnly}
          busyKey={busyKey}
          pending={busy?.action === "unbump"}
          onUnbump={onUnbump}
        />
      ) : null}

      <div className="grid items-start gap-4 md:grid-cols-3">
        {TICKET_COLUMNS.map((column) => (
          <section
            key={column}
            data-testid={`column-${column}`}
            aria-label={STATION_COPY.columnCount(
              STATION_COPY.columns[column],
              columns[column].length,
            )}
            className="flex min-w-0 flex-col gap-3"
          >
            <h2 className="text-heading font-semibold text-ink">
              {STATION_COPY.columns[column]}{" "}
              <span className="font-normal text-ink-muted tn">{columns[column].length}</span>
            </h2>
            {columns[column].length === 0 ? (
              <EmptyState title={STATION_COPY.emptyColumn[column]} as="p" compact />
            ) : (
              columns[column].map((t) => (
                <TicketCard
                  key={t.key}
                  ticket={t}
                  now={now}
                  role={role}
                  readOnly={readOnly}
                  busy={busyKey === t.key}
                  pending={busy?.key === t.key ? busy.action : null}
                  handlers={handlers}
                />
              ))
            )}
          </section>
        ))}
      </div>
    </section>
  );
}
