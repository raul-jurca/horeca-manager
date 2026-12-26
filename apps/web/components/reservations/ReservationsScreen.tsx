"use client";

import type { StaffBookingInput, TenantRole, UpdateReservationSettingsInput } from "@repo/shared";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { useTablesChannel } from "@/lib/realtime/use-tables-channel";
import {
  assignReservationTable,
  cancelReservation,
  changeReservation,
  confirmReservation,
  createStaffBooking,
  declineReservation,
  eraseReservationGuest,
  getStaffDayAction,
  markArrived,
  markNoShow,
  updateReservationSettings,
} from "@/app/r/[tenant]/pos/reservations/actions";
import { roleMayWrite } from "@/components/pos/order-rules";
import { useNow } from "@/components/pos/use-now";
import {
  AlertIcon,
  Badge,
  Button,
  CalendarIcon,
  CheckIcon,
  CloseIcon,
  Notice,
  cn,
} from "@/components/ui";
import { reservationsCopy } from "@/lib/copy/reservations";
import { localDayString } from "@/lib/domain/reservations/day";
import {
  addDays,
  canEraseGuest,
  dayTotals,
  dayWindow,
  formatDayLabel,
  noShowAllowed,
  type StaffAction,
} from "@/lib/domain/reservations/staff-view";
import { clockOffset, serverNow } from "@/lib/realtime/clock";
import { useReservationsChannel } from "@/lib/realtime/use-reservations-channel";
import { safeCall } from "@/lib/reservations/safe-call";
import { reservationError } from "@/lib/reservations/errors";
import type {
  ReservationActionResult,
  StaffDaySnapshot,
  StaffReservationRow,
  StaffWriteData,
} from "@/lib/reservations/types";
import { ChangeDialog, EraseDialog, ReasonDialog, TableDialog, type SubmitResult } from "./Dialogs";
import { DetailPanel, type PanelError } from "./DetailPanel";
import { DayList, MessageList, RequestList } from "./Lists";
import { NewBookingDialog } from "./NewBookingDialog";
import { SettingsDialog } from "./SettingsDialog";

const copy = reservationsCopy.staff;

type Dialog =
  | { kind: "new" }
  | { kind: "settings" }
  | { kind: "confirm" | "assign" | "decline" | "cancel" | "change" | "erase"; id: string };

type StaffNotice = { text: string; phone?: string };

const MANAGE_ROLES: readonly TenantRole[] = ["owner", "manager"];

/**
 * `/pos/reservations`. The server renders the first day; after that the screen reloads the day through
 * `getStaffDayAction` whenever the Realtime channel (re)subscribes or reports a change, after every write,
 * and when the day changes. Writes run one at a time (a second tap while one is pending does nothing).
 */
export function ReservationsScreen({
  slug,
  initial,
  tablesHref,
}: {
  slug: string;
  initial: StaffDaySnapshot;
  /** Base URL of the order screens, e.g. `/r/bistro/pos/tables`. */
  tablesHref: string;
}) {
  const router = useRouter();
  const [snap, setSnap] = useState(initial);
  const [offset, setOffset] = useState(() => clockOffset(initial.serverTime, Date.now()));
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  /** The write started from the detail panel itself (the others open a dialog), for its pending label. */
  const [panelAction, setPanelAction] = useState<"arrived" | "no_show" | null>(null);
  const busyRef = useRef(false);
  const [notice, setNotice] = useState<StaffNotice | null>(null);
  const [panelError, setPanelError] = useState<PanelError | null>(null);
  const dayRef = useRef(initial.day);
  const requestId = useRef(0);
  const clock = useNow();

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    let res: StaffDaySnapshot;
    try {
      res = await getStaffDayAction(slug, dayRef.current);
    } catch {
      if (id === requestId.current) setLoadFailed(true);
      return;
    }
    if (id !== requestId.current) return; // a newer reload is in flight or done
    dayRef.current = res.day;
    setSnap(res);
    setOffset(clockOffset(res.serverTime, Date.now()));
    setLoadFailed(false);
  }, [slug]);

  const status = useReservationsChannel({
    tenantId: snap.tenantId,
    onChange: () => void reload(),
    onSubscribed: () => void reload(),
  });

  // A table added, renamed, moved or archived in /manage/tables (spec 006 AC 17-18): reload the pickers.
  useTablesChannel(snap.tenantId, () => void reload(), { onSubscribed: () => void reload() });

  const nowMs = serverNow(offset, clock > 0 ? clock : Date.parse(snap.serverTime) - offset);
  const window = dayWindow(nowMs, snap.timezone, snap.settings.horizon_days);
  const tableLabels = useMemo(
    () => new Map([...snap.archivedTables, ...snap.tables].map((t) => [t.id, t.label])),
    [snap.tables, snap.archivedTables],
  );
  const findRow = (id: string) =>
    [...snap.reservations, ...snap.toConfirm].find((r) => r.id === id) ?? null;
  const selected = selectedId ? findRow(selectedId) : null;
  const canManage = MANAGE_ROLES.includes(snap.role);
  const totals = dayTotals(snap.reservations);

  // The wanted day is set at once (a ref), so a reload that the channel or a write starts meanwhile asks
  // for the same day, and two quick taps on "Next day" step twice instead of landing on one day.
  function changeDay(day: string) {
    if (day < window.min || day > window.max) return;
    dayRef.current = day;
    setSelectedId(null);
    setPanelError(null);
    void reload();
  }

  /** One write at a time; reload after it, success or not. */
  async function perform(
    op: () => Promise<ReservationActionResult<StaffWriteData>>,
  ): Promise<ReservationActionResult<StaffWriteData>> {
    if (busyRef.current) {
      return { ok: false, error: { code: "internal", message: copy.busy } };
    }
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    setPanelError(null);
    try {
      const res = await safeCall(op);
      if (res.ok && res.data.messageNotSent) {
        setNotice({
          text: copy.messageNotSent(res.data.messageNotSent.phone),
          phone: res.data.messageNotSent.phone,
        });
      }
      await reload();
      return res;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  /** For a dialog: the error text to show in it, or null (the dialog closes). */
  async function viaDialog(
    op: () => Promise<ReservationActionResult<StaffWriteData>>,
  ): SubmitResult {
    const res = await perform(op);
    if (!res.ok) return res.error.message;
    setDialog(null);
    return null;
  }

  async function direct(op: () => Promise<ReservationActionResult<StaffWriteData>>) {
    const res = await perform(op);
    if (!res.ok) setPanelError({ code: res.error.code, message: res.error.message });
    return res;
  }

  async function onAction(action: StaffAction, row: StaffReservationRow) {
    setPanelError(null);
    switch (action) {
      case "confirm":
        return setDialog({ kind: "confirm", id: row.id });
      case "decline":
        return setDialog({ kind: "decline", id: row.id });
      case "cancel":
        return setDialog({ kind: "cancel", id: row.id });
      case "change_time":
        return setDialog({ kind: "change", id: row.id });
      case "change_table":
        return setDialog({ kind: "assign", id: row.id });
      case "no_show": {
        if (!noShowAllowed(row.starts_at, nowMs)) {
          return setPanelError({ code: "too_early", message: reservationsCopy.errors.too_early });
        }
        if (!busyRef.current) setPanelAction("no_show");
        try {
          await direct(() => markNoShow(slug, { id: row.id }));
        } finally {
          setPanelAction(null);
        }
        return;
      }
      case "arrived": {
        if (!busyRef.current) setPanelAction("arrived");
        let res: Awaited<ReturnType<typeof direct>>;
        try {
          res = await direct(() => markArrived(slug, { id: row.id }));
        } finally {
          setPanelAction(null);
        }
        if (!res.ok) return;
        const label = res.data.table_id ? (tableLabels.get(res.data.table_id) ?? "") : "";
        if (res.data.table_id && roleMayWrite(snap.role)) {
          router.push(`${tablesHref}/${res.data.table_id}`);
        } else {
          setNotice((n) => ({
            ...n,
            text: n
              ? `${copy.detail.seatedNoOrder(label)} ${n.text}`
              : copy.detail.seatedNoOrder(label),
          }));
        }
      }
    }
  }

  const dialogRow = dialog && "id" in dialog ? findRow(dialog.id) : null;

  return (
    <div className={cn("flex flex-col gap-4", selected && "pb-72 lg:pb-0")}>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-2 text-title font-semibold text-ink">{copy.title}</h1>
        <div role="group" aria-label={copy.dayPicker.label} className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            aria-label={copy.dayPicker.previous}
            disabled={snap.day <= window.min}
            onClick={() => changeDay(addDays(dayRef.current, -1))}
          >
            <span aria-hidden="true">‹</span>
          </Button>
          <span
            className="tn min-w-32 text-center text-body font-medium text-ink"
            data-testid="day-label"
          >
            {formatDayLabel(snap.day)}
          </span>
          <Button
            variant="outline"
            size="icon"
            aria-label={copy.dayPicker.next}
            disabled={snap.day >= window.max}
            onClick={() => changeDay(addDays(dayRef.current, 1))}
          >
            <span aria-hidden="true">›</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={snap.day === window.min}
            onClick={() => changeDay(window.min)}
          >
            {copy.dayPicker.today}
          </Button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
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
          {canManage ? (
            <Button variant="outline" size="sm" onClick={() => setDialog({ kind: "settings" })}>
              {copy.settings}
            </Button>
          ) : null}
          <Button size="sm" onClick={() => setDialog({ kind: "new" })}>
            <CalendarIcon size={18} />
            {copy.newBooking}
          </Button>
        </div>
      </div>

      {/* a live region that stays mounted, so a notice added to it is announced */}
      <div role="status" className="empty:hidden">
        {notice ? (
          <Notice
            data-testid="notice"
            tone={notice.phone ? "warning" : "success"}
            action={
              <Button
                variant="ghost"
                size="icon"
                aria-label={copy.detail.close}
                onClick={() => setNotice(null)}
              >
                <CloseIcon />
              </Button>
            }
          >
            <span>{notice.text}</span>
            {notice.phone ? (
              <>
                {" "}
                <a
                  href={`tel:${notice.phone}`}
                  className="tn inline-flex min-h-11 items-center font-medium underline focus-ring"
                >
                  {copy.detail.callGuest(notice.phone)}
                </a>
              </>
            ) : null}
          </Notice>
        ) : null}
      </div>
      {loadFailed ? (
        <Notice
          tone="danger"
          action={
            <Button size="sm" variant="outline" onClick={() => void reload()}>
              {copy.retry}
            </Button>
          }
        >
          {copy.loadError}
        </Notice>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <section aria-labelledby="res-to-confirm" className="flex flex-col gap-3">
            <h2
              id="res-to-confirm"
              className="flex items-center gap-2 text-heading font-semibold text-ink"
            >
              {copy.toConfirm}
              <Badge tone="warning">{snap.toConfirm.length}</Badge>
            </h2>
            <RequestList
              rows={snap.toConfirm}
              timeZone={snap.timezone}
              selectedId={selectedId}
              busy={busy}
              onSelect={(id) => {
                setPanelError(null);
                setSelectedId(id);
              }}
              onConfirm={(r) => setDialog({ kind: "confirm", id: r.id })}
              onDecline={(r) => setDialog({ kind: "decline", id: r.id })}
            />
          </section>

          <section aria-labelledby="res-day" className="flex flex-col gap-3">
            <h2
              id="res-day"
              className="flex flex-wrap items-baseline gap-x-3 text-heading font-semibold text-ink"
            >
              {snap.day === window.min ? copy.dayPicker.today : formatDayLabel(snap.day)}
              <span className="text-body-sm font-normal text-ink-muted">
                {copy.dayTotals(totals.bookings, totals.guests)}
              </span>
            </h2>
            <DayList
              rows={snap.reservations}
              timeZone={snap.timezone}
              tableLabels={tableLabels}
              selectedId={selectedId}
              onSelect={(id) => {
                setPanelError(null);
                setSelectedId(id);
              }}
            />
          </section>

          <section aria-labelledby="res-messages" className="flex flex-col gap-3">
            <h2
              id="res-messages"
              className="flex items-center gap-2 text-heading font-semibold text-ink"
            >
              {copy.messages}
              <Badge tone={snap.messages.length > 0 ? "warning" : "neutral"}>
                {snap.messages.length}
              </Badge>
            </h2>
            <MessageList rows={snap.messages} timeZone={snap.timezone} />
          </section>
        </div>

        <DetailPanel
          row={selected}
          tableLabel={selected?.table_id ? (tableLabels.get(selected.table_id) ?? null) : null}
          timeZone={snap.timezone}
          nowMs={nowMs}
          busy={busy}
          pendingAction={panelAction}
          error={panelError}
          tableHref={
            selected?.table_id && roleMayWrite(snap.role)
              ? `${tablesHref}/${selected.table_id}`
              : null
          }
          onAction={(a) => selected && void onAction(a, selected)}
          onErase={
            canManage && selected && canEraseGuest(selected, nowMs)
              ? () => setDialog({ kind: "erase", id: selected.id })
              : undefined
          }
          onClose={() => setSelectedId(null)}
        />
      </div>

      {dialog?.kind === "new" ? (
        <NewBookingDialog
          slug={slug}
          window={window}
          onClose={() => setDialog(null)}
          onSubmit={async (input: StaffBookingInput) => {
            const failure = await viaDialog(async () => {
              const res = await createStaffBooking(slug, input);
              if (res.ok) {
                // show the booking's own day (perform reloads it next) with the booking selected
                dayRef.current = localDayString(Date.parse(res.data.starts_at), snap.timezone);
                setSelectedId(res.data.id);
              }
              return res;
            });
            if (failure === null) {
              const label = formatDayLabel(dayRef.current);
              setNotice((n) => ({
                ...n,
                text: [copy.form.created(label), n?.text].filter(Boolean).join(" "),
              }));
            }
            return failure;
          }}
        />
      ) : null}
      {dialog?.kind === "settings" && canManage ? (
        <SettingsDialog
          settings={snap.settings}
          onClose={() => setDialog(null)}
          onSubmit={async (input: UpdateReservationSettingsInput) => {
            if (busyRef.current) return copy.dialog.cancel;
            busyRef.current = true;
            setBusy(true);
            try {
              const res = await safeCall(() => updateReservationSettings(slug, input));
              if (!res.ok) return res.error.message;
              setNotice({ text: copy.settingsForm.saved });
              setDialog(null);
              await reload();
              return null;
            } finally {
              busyRef.current = false;
              setBusy(false);
            }
          }}
        />
      ) : null}
      {dialogRow && (dialog?.kind === "confirm" || dialog?.kind === "assign") ? (
        <TableDialog
          slug={slug}
          row={dialogRow}
          mode={dialog.kind}
          onClose={() => setDialog(null)}
          onSubmit={(tableId) =>
            viaDialog(() =>
              dialog.kind === "confirm"
                ? confirmReservation(slug, { id: dialogRow.id, table_id: tableId })
                : tableId
                  ? assignReservationTable(slug, { id: dialogRow.id, table_id: tableId })
                  : Promise.resolve({
                      ok: false as const,
                      error: reservationError("invalid_input"),
                    }),
            )
          }
        />
      ) : null}
      {dialogRow && (dialog?.kind === "decline" || dialog?.kind === "cancel") ? (
        <ReasonDialog
          title={dialog.kind === "decline" ? copy.dialog.declineTitle : copy.dialog.cancelTitle}
          submitLabel={
            dialog.kind === "decline" ? copy.dialog.declineSubmit : copy.dialog.cancelSubmit
          }
          onClose={() => setDialog(null)}
          onSubmit={(reason) =>
            viaDialog(() =>
              dialog.kind === "decline"
                ? declineReservation(slug, { id: dialogRow.id, reason })
                : cancelReservation(slug, { id: dialogRow.id, reason }),
            )
          }
        />
      ) : null}
      {dialogRow && dialog?.kind === "erase" ? (
        <EraseDialog
          onClose={() => setDialog(null)}
          onSubmit={() => viaDialog(() => eraseReservationGuest(slug, { id: dialogRow.id }))}
        />
      ) : null}
      {dialogRow && dialog?.kind === "change" ? (
        <ChangeDialog
          slug={slug}
          row={dialogRow}
          timeZone={snap.timezone}
          window={window}
          onClose={() => setDialog(null)}
          onSubmit={(change) =>
            viaDialog(() => changeReservation(slug, { id: dialogRow.id, ...change }))
          }
        />
      ) : null}
    </div>
  );
}
