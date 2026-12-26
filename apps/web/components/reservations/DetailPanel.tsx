import Link from "next/link";
import { useEffect, useRef } from "react";
import {
  Button,
  CloseIcon,
  DescriptionList,
  Notice,
  PendingButton,
  buttonClasses,
} from "@/components/ui";
import { reservationsCopy } from "@/lib/copy/reservations";
import {
  formatClock,
  formatWhen,
  noShowAllowed,
  noShowOpensAt,
  staffActionsFor,
  type StaffAction,
} from "@/lib/domain/reservations/staff-view";
import type { StaffReservationRow } from "@/lib/reservations/types";
import { BookingStatus } from "./StatusBadges";

const copy = reservationsCopy.staff;

export type PanelError = { code: string; message: string };

/**
 * The selected booking: phone (tap to call), note, source, table, and the actions its status allows.
 * A side panel on tablets (lg and up), a bottom sheet on phones and portrait tablets, like the table
 * summary of the map. Every button is disabled while a write is pending (no double submit); No-show
 * stays focusable before start + 15 minutes and explains itself.
 */
export function DetailPanel({
  row,
  tableLabel,
  timeZone,
  nowMs,
  busy,
  pendingAction = null,
  error,
  tableHref,
  onAction,
  onErase,
  onClose,
}: {
  row: StaffReservationRow | null;
  tableLabel: string | null;
  timeZone: string;
  /** Server time, for the no-show window. */
  nowMs: number;
  busy: boolean;
  /** The write that this panel started and that is in flight, for its pending label. */
  pendingAction?: "arrived" | "no_show" | null;
  error: PanelError | null;
  /** The order screen of the booking's table, when the role may open it. */
  tableHref: string | null;
  onAction: (action: StaffAction) => void;
  /** Set only when the role may erase (owner, manager) and the booking is eligible (spec 007 AC 6). */
  onErase?: () => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  // A disabled button drops focus to the page when a write starts; hand it back to the panel when it ends.
  useEffect(() => {
    if (!busy && document.activeElement === document.body) panel.current?.focus();
  }, [busy]);
  const base =
    "rounded-t-card border-t border-line bg-surface-raised p-4 shadow-lg lg:sticky lg:top-4 lg:self-start lg:rounded-card lg:border lg:shadow-none";
  if (!row) {
    return (
      <aside aria-label={copy.detail.label} className={`${base} hidden lg:block`}>
        <p className="text-body text-ink-muted">{copy.detail.selectPrompt}</p>
      </aside>
    );
  }
  const actions = staffActionsFor(row.status);
  const has = (a: StaffAction) => actions.includes(a);
  const noShowOpen = noShowAllowed(row.starts_at, nowMs);
  // After "table still occupied" the way forward is another table: Change table becomes the main action.
  const occupied = error?.code === "table_occupied";
  const noShowHint = `no-show-hint-${row.id}`;
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label={copy.detail.label}
      data-testid="detail-panel"
      className={`${base} focus:outline-none fixed inset-x-0 bottom-0 z-30 max-h-[65dvh] overflow-y-auto lg:max-h-none`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-title font-semibold text-ink">{row.name}</h2>
          <p className="tn text-body-sm text-ink-muted">
            {formatWhen(row.starts_at, timeZone)} · {copy.party(row.party)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <BookingStatus status={row.status} />
          <Button
            variant="ghost"
            size="icon"
            aria-label={copy.detail.close}
            className="lg:hidden"
            onClick={onClose}
          >
            <CloseIcon />
          </Button>
        </div>
      </div>

      <DescriptionList
        layout="inline"
        dense
        className="mt-3"
        items={[
          {
            key: "phone",
            term: copy.detail.phone,
            details: row.phone ? (
              <a
                href={`tel:${row.phone}`}
                aria-label={copy.detail.callGuest(row.phone)}
                className="tn inline-flex min-h-11 items-center font-medium text-brand-ink underline focus-ring"
              >
                {row.phone}
              </a>
            ) : row.erased_at ? (
              <span className="text-ink-muted">{copy.detail.erased}</span>
            ) : null,
          },
          { key: "table", term: copy.detail.table, details: tableLabel ?? copy.noTable },
          {
            key: "source",
            term: copy.detail.source,
            details: row.source === "online" ? copy.detail.sourceOnline : copy.detail.sourceStaff,
          },
          {
            key: "note",
            term: copy.detail.note,
            details: (
              <span className="break-words">
                {row.note ?? <span className="text-ink-muted">{copy.detail.noNote}</span>}
              </span>
            ),
          },
        ]}
      />

      {error ? (
        <Notice tone="danger" className="mt-3">
          {error.message}
        </Notice>
      ) : null}

      {actions.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {has("confirm") ? (
            <Button disabled={busy} onClick={() => onAction("confirm")}>
              {copy.confirm}
            </Button>
          ) : null}
          {has("arrived") ? (
            <PendingButton
              variant={occupied ? "outline" : "primary"}
              pending={busy && pendingAction === "arrived"}
              pendingLabel={copy.detail.pending}
              disabled={busy}
              onClick={() => onAction("arrived")}
            >
              {copy.arrived}
            </PendingButton>
          ) : null}
          {has("change_table") ? (
            <Button
              variant={occupied ? "primary" : "outline"}
              disabled={busy}
              onClick={() => onAction("change_table")}
            >
              {row.table_id ? copy.changeTable : copy.detail.assignTable}
            </Button>
          ) : null}
          {has("change_time") ? (
            <Button variant="outline" disabled={busy} onClick={() => onAction("change_time")}>
              {copy.changeTime}
            </Button>
          ) : null}
          {has("no_show") ? (
            <PendingButton
              variant="outline"
              pending={busy && pendingAction === "no_show"}
              pendingLabel={copy.detail.pending}
              disabled={busy}
              aria-describedby={noShowOpen ? undefined : noShowHint}
              data-too-early={noShowOpen ? undefined : "true"}
              className={noShowOpen ? undefined : "text-ink-muted"}
              onClick={() => onAction("no_show")}
            >
              {copy.noShow}
            </PendingButton>
          ) : null}
          {has("decline") ? (
            <Button variant="outline" disabled={busy} onClick={() => onAction("decline")}>
              {copy.decline}
            </Button>
          ) : null}
          {has("cancel") ? (
            <Button variant="outline" disabled={busy} onClick={() => onAction("cancel")}>
              {copy.cancel}
            </Button>
          ) : null}
        </div>
      ) : null}
      {row.erased_at ? (
        <p className="mt-3 text-body-sm text-ink-muted">{copy.detail.guestErased}</p>
      ) : null}
      {onErase ? (
        <div className="mt-4">
          <Button variant="outline" disabled={busy} onClick={onErase}>
            {copy.detail.eraseGuest}
          </Button>
        </div>
      ) : null}
      {has("no_show") && !noShowOpen ? (
        <p id={noShowHint} className="mt-2 text-body-sm text-ink-muted">
          {copy.detail.noShowFrom(
            formatClock(new Date(noShowOpensAt(row.starts_at)).toISOString(), timeZone),
          )}
        </p>
      ) : null}
      {row.status === "seated" && tableHref ? (
        <Link href={tableHref} className={buttonClasses({ variant: "outline", className: "mt-4" })}>
          {copy.detail.openTable}
        </Link>
      ) : null}
    </aside>
  );
}
