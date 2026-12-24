"use client";

import { useCallback, useMemo, useRef, useState, type CSSProperties } from "react";
import { getPosSnapshotAction } from "@/app/r/[tenant]/pos/actions";
import { AlertIcon, Badge, CheckIcon, cn } from "@/components/ui";
import { clockOffset, elapsedSince } from "@/lib/realtime/clock";
import { useTenantChannel } from "@/lib/realtime/use-tenant-channel";
import type { PosMapTable, PosSnapshot } from "@/lib/pos/types";
import { TableSummary } from "./TableSummary";
import { TableTile } from "./TableTile";
import { formatElapsed, stateOfMapTable } from "./table-view";
import { useNow } from "./use-now";

/**
 * The live table map. The server renders the first snapshot; after that it reloads a snapshot
 * through `getPosSnapshotAction` whenever the Realtime channel (re)subscribes or reports a change.
 * `pos_x` / `pos_y` are grid units; the map scales them to fit the area (from `md` up). On phones
 * the tiles flow in reading order, two per row.
 */
export function TableMap({
  slug,
  initial,
  tablesHref,
  readOnly = false,
}: {
  slug: string;
  initial: PosSnapshot;
  /** Tenant-aware base URL of the order screens, e.g. `/r/bistro/pos/tables`. */
  tablesHref: string;
  readOnly?: boolean;
}) {
  const [snapshot, setSnapshot] = useState(initial);
  const [offset, setOffset] = useState(() => clockOffset(initial.serverTime, Date.now()));
  const [error, setError] = useState<string | null>(null);
  const [areaId, setAreaId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const now = useNow();
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    let res: Awaited<ReturnType<typeof getPosSnapshotAction>>;
    try {
      res = await getPosSnapshotAction(slug);
    } catch {
      if (id === requestId.current) setError("Something went wrong. Try again.");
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

  const status = useTenantChannel({
    tenantId: snapshot.tenantId,
    onChange: reload,
    onSubscribed: reload,
  });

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
    <div className={cn("flex flex-col gap-4", selected && "pb-48 lg:pb-0")}>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-2 text-title font-semibold text-ink">POS</h1>
        {snapshot.areas.length > 1 ? (
          <div role="group" aria-label="Areas" className="flex flex-wrap gap-2">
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
              Live
            </Badge>
          ) : (
            <Badge tone="warning" icon={<AlertIcon size={14} />}>
              {status === "connecting" ? "Connecting…" : "Offline, reconnecting"}
            </Badge>
          )}
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-body font-medium text-danger-ink">
          <span aria-hidden="true">! </span>
          {error}
        </p>
      ) : null}

      {tableCount === 0 ? (
        <div className="rounded-card border border-line bg-surface p-6">
          <p className="text-heading font-semibold text-ink">No tables yet</p>
          <p className="text-body text-ink-muted">
            This restaurant has no tables set up. They will appear here once they are added.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section aria-label={area ? `Tables in ${area.name}` : "Tables"}>
            {area && area.tables.length > 0 ? (
              <AreaGrid
                tables={area.tables}
                selectedId={selectedId}
                onSelect={setSelectedId}
                elapsedLabel={elapsedLabel}
              />
            ) : (
              <p className="rounded-card border border-line bg-surface p-6 text-body text-ink-muted">
                No tables in this area.
              </p>
            )}
          </section>
          <TableSummary
            table={selected}
            state={selected ? stateOfMapTable(selected) : null}
            elapsed={selected ? elapsedLabel(selected) : null}
            orderHref={selected ? `${tablesHref}/${selected.id}` : null}
            readOnly={readOnly}
            onClose={() => setSelectedId(null)}
          />
        </div>
      )}
    </div>
  );
}

function AreaGrid({
  tables,
  selectedId,
  onSelect,
  elapsedLabel,
}: {
  tables: PosMapTable[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  elapsedLabel: (t: PosMapTable) => string | null;
}) {
  // Each table takes 2x2 grid units (the seed spaces tables 2 apart); the grid is as large as the
  // furthest table needs.
  const cols = Math.max(...tables.map((t) => t.pos_x)) + 2;
  const rows = Math.max(...tables.map((t) => t.pos_y)) + 2;
  const ordered = [...tables].sort((a, b) => a.pos_y - b.pos_y || a.pos_x - b.pos_x);
  return (
    <div
      style={{ "--cols": cols, "--rows": rows } as CSSProperties}
      className={cn(
        "grid grid-cols-2 gap-3 min-[480px]:grid-cols-3",
        // From md the tables sit at their positions, scaled so the whole area fits the viewport.
        "md:gap-2 md:[grid-template-columns:repeat(var(--cols),minmax(0,1fr))]",
        "md:[grid-auto-rows:clamp(1.5rem,calc((100dvh_-_20rem)/var(--rows)),4.5rem)]",
      )}
    >
      {ordered.map((t) => (
        <TableTile
          key={t.id}
          table={t}
          state={stateOfMapTable(t)}
          elapsed={elapsedLabel(t)}
          selected={t.id === selectedId}
          onSelect={onSelect}
          className="min-h-24 md:min-h-0 md:[grid-column:var(--c)/span_2] md:[grid-row:var(--r)/span_2]"
          style={{ "--c": t.pos_x + 1, "--r": t.pos_y + 1 } as CSSProperties}
        />
      ))}
    </div>
  );
}
