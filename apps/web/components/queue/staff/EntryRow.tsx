"use client";

import type { ReactNode } from "react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  Badge,
  Button,
  ClockIcon,
  DoorIcon,
  GlobeIcon,
  PhoneIcon,
  UserIcon,
  cn,
} from "@/components/ui";
import { formatWait, queueCopy } from "@/lib/copy/queue";
import { moveOptions } from "@/lib/domain/queue/staff-view";
import { formatClock } from "@/lib/domain/reservations/staff-view";
import type { StaffQueueEntry } from "@/lib/queue/types";

const copy = queueCopy.staff;

export type RowAction = "call" | "seat" | "no_show" | "remove" | "up" | "down";

/** What the right-hand side says: the estimate of a waiting group, or when and where a called one was called. */
export function etaText(entry: StaffQueueEntry, timeZone: string): string {
  if (entry.status === "called") {
    const at = entry.called_at
      ? copy.calledAt(formatClock(entry.called_at, timeZone))
      : copy.status.called;
    return entry.table_label ? `${at} · ${copy.tableOf(entry.table_label)}` : at;
  }
  if (entry.eta_minutes === null) return copy.askStaff;
  if (entry.eta_minutes === 0) return copy.etaNow;
  return `~${formatWait(entry.eta_minutes)}`;
}

function Meta({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {icon}
      {children}
    </span>
  );
}

/**
 * One group in the queue. Source (door or online) and status are shown by an icon and a word, never by colour
 * alone. The phone is staff-only data and is a `tel:` link with a 44 px target.
 */
export function EntryRow({
  entry,
  areaName,
  timeZone,
  waited,
  lastRank,
  busy,
  onAction,
}: {
  entry: StaffQueueEntry;
  areaName: string | null;
  timeZone: string;
  /** Whole minutes since joining, on server time. */
  waited: number;
  lastRank: number;
  busy: boolean;
  onAction: (action: RowAction, entry: StaffQueueEntry) => void;
}) {
  const called = entry.status === "called";
  const move = moveOptions(entry.status, entry.rank, lastRank);
  const source = entry.source === "door" ? copy.sourceDoor : copy.sourceOnline;
  return (
    <li
      data-testid="queue-entry"
      data-status={entry.status}
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card border p-3",
        called ? "border-brand bg-brand-soft" : "border-line bg-surface",
      )}
    >
      <span
        aria-label={entry.rank ? copy.positionLabel(entry.rank) : copy.status.called}
        role="img"
        className={cn(
          "tn flex size-14 shrink-0 items-center justify-center rounded-pill border-2 text-heading font-semibold",
          called ? "border-brand bg-brand text-on-brand" : "border-line-strong bg-surface text-ink",
        )}
      >
        {entry.rank ?? <UserIcon size={22} />}
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="truncate text-heading font-semibold text-ink">{entry.name}</h3>
          {called ? (
            <Badge tone="brand" icon={<UserIcon size={14} />}>
              {copy.status.called}
            </Badge>
          ) : (
            <Badge tone="neutral" icon={<ClockIcon size={14} />}>
              {copy.status.waiting}
            </Badge>
          )}
        </div>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-body-sm text-ink-muted">
          <span className="tn">{queueCopy.staff.groupSize(entry.party)}</span>
          <Meta icon={entry.source === "door" ? <DoorIcon size={16} /> : <GlobeIcon size={16} />}>
            {source}
          </Meta>
          {areaName ? <span>{copy.area(areaName)}</span> : null}
          <span className="tn">{copy.waited(waited)}</span>
        </p>
        {entry.phone ? (
          <a
            href={`tel:${entry.phone}`}
            aria-label={copy.callPhone(entry.phone)}
            className="tn -ml-1 mt-0.5 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-body-sm font-medium text-brand-ink underline focus-ring"
          >
            <PhoneIcon size={16} />
            {entry.phone}
          </a>
        ) : null}
      </div>
      <p className="tn text-body font-medium text-ink" data-testid="entry-eta">
        {etaText(entry, timeZone)}
      </p>
      <div
        role="group"
        aria-label={copy.actionsFor(entry.name)}
        className="flex flex-wrap items-center gap-2"
      >
        {move.up || move.down ? (
          <>
            <Button
              variant="outline"
              size="icon"
              aria-label={copy.moveUpFor(entry.name)}
              title={copy.moveUp}
              disabled={busy || !move.up}
              onClick={() => onAction("up", entry)}
            >
              <ArrowUpIcon />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label={copy.moveDownFor(entry.name)}
              title={copy.moveDown}
              disabled={busy || !move.down}
              onClick={() => onAction("down", entry)}
            >
              <ArrowDownIcon />
            </Button>
          </>
        ) : null}
        {called ? (
          <Button
            variant="dark"
            size="sm"
            aria-label={copy.seatFor(entry.name)}
            disabled={busy}
            onClick={() => onAction("seat", entry)}
          >
            {copy.seat}
          </Button>
        ) : (
          <>
            <Button
              variant={entry.rank === 1 ? "dark" : "outline"}
              size="sm"
              aria-label={copy.callFor(entry.name)}
              disabled={busy}
              onClick={() => onAction("call", entry)}
            >
              {copy.call}
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label={copy.seatFor(entry.name)}
              disabled={busy}
              onClick={() => onAction("seat", entry)}
            >
              {copy.seat}
            </Button>
          </>
        )}
        {called ? (
          <Button
            variant="outline"
            size="sm"
            aria-label={copy.noShowFor(entry.name)}
            disabled={busy}
            onClick={() => onAction("no_show", entry)}
          >
            {copy.noShow}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          aria-label={copy.removeFor(entry.name)}
          disabled={busy}
          onClick={() => onAction("remove", entry)}
        >
          {copy.remove}
        </Button>
      </div>
    </li>
  );
}
