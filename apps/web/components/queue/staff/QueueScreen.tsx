"use client";

import {
  QUEUE_PARTY_MAX,
  type QueueArea,
  type QueueSettings,
  type UpdateQueueSettingsInput,
} from "@repo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addWalkIn,
  callEntry,
  getStaffQueueAction,
  markNoShow,
  moveEntry,
  removeEntry,
  seatEntry,
  updateQueueSettings,
} from "@/app/r/[tenant]/pos/queue/actions";
import { roleMayWrite } from "@/components/pos/order-rules";
import { useNow } from "@/components/pos/use-now";
import {
  AlertIcon,
  Badge,
  Button,
  buttonClasses,
  CheckIcon,
  CloseIcon,
  Modal,
  QueueIcon,
  cn,
} from "@/components/ui";
import { queueCopy } from "@/lib/copy/queue";
import {
  previewWalkIn,
  roleMayEditQueueSettings,
  waitedMinutes,
} from "@/lib/domain/queue/staff-view";
import { QR_OPTIONS } from "@/lib/qr/options";
import { safeCall } from "@/lib/queue/safe-call";
import type { QueueActionResult, StaffQueueEntry, StaffQueueSnapshot } from "@/lib/queue/types";
import { useQueueChannel } from "@/lib/realtime/use-queue-channel";
import { clockOffset, serverNow } from "@/lib/realtime/clock";
import {
  Problem,
  RemoveDialog,
  NoShowConfirmDialog,
  TableDialog,
  type SubmitResult,
} from "./Dialogs";
import { EntryRow, type RowAction } from "./EntryRow";
import { SettingsDialog } from "./SettingsDialog";
import { TrackingQr } from "./TrackingQr";
import { WalkInForm, type WalkInValues } from "./WalkInForm";

const copy = queueCopy.staff;

type Dialog =
  | { kind: "settings" }
  | { kind: "qr" }
  | { kind: "call" | "seat" | "remove" | "no_show"; id: string };

type WalkInLink = { name: string; link: string | null };

/**
 * `/pos/queue`. The server renders the first list; after that the screen reloads it through
 * `getStaffQueueAction` when the Realtime channel (re)subscribes or reports a change, when the tab regains focus
 * (the fallback if Realtime is down), and after every write. Writes run one at a time.
 */
export function QueueScreen({
  slug,
  initial,
  areas,
  settings: initialSettings,
  tablesHref,
  screenHref,
}: {
  slug: string;
  initial: StaffQueueSnapshot;
  areas: QueueArea[];
  /** Loaded by the page for owner and manager only; null for everyone else. */
  settings: QueueSettings | null;
  /** Base URL of the order screens, e.g. `/r/bistro/pos/tables`. */
  tablesHref: string;
  /** The public entrance screen. */
  screenHref: string;
}) {
  const router = useRouter();
  const [snap, setSnap] = useState(initial);
  const [offset, setOffset] = useState(() => clockOffset(initial.serverNow, Date.now()));
  const [settings, setSettings] = useState(initialSettings);
  const [loadFailed, setLoadFailed] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [walkInLink, setWalkInLink] = useState<WalkInLink | null>(null);
  const [previewInput, setPreviewInput] = useState<{ party: number | null; areaId: string | null }>(
    { party: 2, areaId: null },
  );
  const requestId = useRef(0);
  const clock = useNow();

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    let res: StaffQueueSnapshot;
    try {
      res = await getStaffQueueAction(slug);
    } catch {
      if (id === requestId.current) setLoadFailed(true);
      return;
    }
    if (id !== requestId.current) return; // a newer reload is in flight or done
    setSnap(res);
    // a dialog about a group that another device just removed, seated or called away has nothing to act on
    setDialog((d) => (d && "id" in d && !res.entries.some((e) => e.id === d.id) ? null : d));
    setOffset(clockOffset(res.serverNow, Date.now()));
    setLoadFailed(false);
  }, [slug]);

  const status = useQueueChannel({
    tenantId: snap.tenantId,
    onChange: () => void reload(),
    onSubscribed: () => void reload(),
  });

  // Fallback when Realtime is down or the tablet slept: refresh as soon as the screen is looked at again.
  useEffect(() => {
    let last = 0;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      // focus and visibilitychange usually fire together: one reload is enough
      if (Date.now() - last < 1000) return;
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

  const nowMs = serverNow(offset, clock > 0 ? clock : Date.parse(snap.serverNow) - offset);
  const areaNames = useMemo(() => new Map(areas.map((a) => [a.id, a.name])), [areas]);
  const lastRank = snap.entries.reduce((max, e) => Math.max(max, e.rank ?? 0), 0);
  const preview =
    previewInput.party === null
      ? null
      : previewWalkIn(snap.etaInputs, previewInput.party, previewInput.areaId, nowMs);
  const canSeeSettings = roleMayEditQueueSettings(snap.role) && settings !== null;
  const findEntry = (id: string) => snap.entries.find((e) => e.id === id) ?? null;
  const dialogEntry = dialog && "id" in dialog ? findEntry(dialog.id) : null;

  /** One write at a time; reload after it, success or not. */
  async function perform<T>(
    op: () => Promise<QueueActionResult<T>>,
  ): Promise<QueueActionResult<T>> {
    if (busyRef.current) {
      return { ok: false, error: { code: "internal", message: copy.busy } };
    }
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    setProblem(null);
    try {
      const res = await safeCall(op);
      await reload();
      return res;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  /** For a dialog: the error text to show in it, or null (the dialog closes). */
  async function viaDialog<T>(op: () => Promise<QueueActionResult<T>>): SubmitResult {
    const res = await perform(op);
    if (!res.ok) return res.error.message;
    setDialog(null);
    return null;
  }

  async function direct<T>(op: () => Promise<QueueActionResult<T>>) {
    const res = await perform(op);
    if (!res.ok) setProblem(res.error.message);
    return res;
  }

  async function onAction(action: RowAction, entry: StaffQueueEntry) {
    setProblem(null);
    switch (action) {
      case "call":
      case "seat":
      case "remove":
        return setDialog({ kind: action, id: entry.id });
      case "up":
      case "down":
        await direct(() => moveEntry(slug, { id: entry.id, direction: action }));
        return;
      case "no_show": {
        // Without `confirmed`: the server refuses before the call timeout, then staff confirm.
        const res = await perform(() => markNoShow(slug, { id: entry.id }));
        if (res.ok) return;
        if (res.error.code === "too_early") return setDialog({ kind: "no_show", id: entry.id });
        setProblem(res.error.message);
      }
    }
  }

  async function onSeat(
    entry: StaffQueueEntry,
    tableId: string | null,
    tableLabel: string | null,
  ): SubmitResult {
    if (tableId === null) return copy.noFreeTable;
    const res = await perform(() => seatEntry(slug, { id: entry.id, table_id: tableId }));
    if (!res.ok) return res.error.message;
    setDialog(null);
    // Only a role that may open orders gets the table's order screen (a host seats without an order).
    if (roleMayWrite(snap.role)) router.push(`${tablesHref}/${res.data.table_id}`);
    else setNotice(copy.seatedNoOrder(tableLabel ?? ""));
    return null;
  }

  async function onWalkIn(values: WalkInValues): SubmitResult {
    const res = await perform(() => addWalkIn(slug, values));
    if (!res.ok) return res.error.message;
    setWalkInLink({ name: values.name, link: res.data.link });
    setDialog({ kind: "qr" });
    setNotice(copy.walkIn.added(values.name));
    return null;
  }

  async function onSettings(input: UpdateQueueSettingsInput): SubmitResult {
    const res = await perform(() => updateQueueSettings(slug, input));
    if (!res.ok) return res.error.message;
    setSettings(res.data);
    setNotice(copy.settings.saved);
    setDialog(null);
    return null;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-title font-semibold text-ink">{copy.title}</h1>
        <p className="tn text-body-sm text-ink-muted" data-testid="queue-summary">
          {snap.groups === 0
            ? copy.summaryEmpty
            : [
                copy.groups(snap.groups),
                copy.people(snap.people),
                snap.nextWaitMinutes === null ? null : copy.nextWait(snap.nextWaitMinutes),
              ]
                .filter(Boolean)
                .join(" · ")}
        </p>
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
          {roleMayEditQueueSettings(snap.role) && settings === null ? (
            <span role="status" className="text-body-sm font-medium text-danger-ink">
              <span aria-hidden="true">! </span>
              {copy.settings.loadFailed}
            </span>
          ) : null}
          {canSeeSettings ? (
            <Button variant="outline" size="sm" onClick={() => setDialog({ kind: "settings" })}>
              {copy.settings.title}
            </Button>
          ) : null}
          <Link href={screenHref} className={buttonClasses({ variant: "outline", size: "sm" })}>
            {copy.publicScreen}
          </Link>
        </div>
      </div>

      <div role="status" className="empty:hidden">
        {notice ? (
          <div
            data-testid="notice"
            className="flex items-center gap-3 rounded-card border border-line bg-success-soft p-3 text-body font-medium text-success-ink"
          >
            <CheckIcon size={18} className="shrink-0" />
            <span>{notice}</span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={copy.close}
              className="ml-auto"
              onClick={() => setNotice(null)}
            >
              <CloseIcon />
            </Button>
          </div>
        ) : null}
      </div>
      <Problem>{problem}</Problem>
      {loadFailed ? (
        <p
          role="alert"
          className="flex flex-wrap items-center gap-3 text-body font-medium text-danger-ink"
        >
          <span>
            <span aria-hidden="true">! </span>
            {copy.loadError}
          </span>
          <Button size="sm" variant="outline" onClick={() => void reload()}>
            {copy.retry}
          </Button>
        </p>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-labelledby="queue-list" className="flex min-w-0 flex-col gap-3">
          <h2 id="queue-list" className="sr-only">
            {copy.listLabel}
          </h2>
          {snap.entries.length === 0 ? (
            <div
              data-testid="queue-empty"
              className="flex flex-col items-center gap-2 rounded-card border border-dashed border-line-strong bg-surface p-8 text-center"
            >
              <QueueIcon size={32} className="text-ink-muted" />
              <p className="text-heading font-semibold text-ink">{copy.empty}</p>
              <p className="text-body text-ink-muted">{copy.emptyHint}</p>
            </div>
          ) : (
            <ol className="flex flex-col gap-2.5">
              {snap.entries.map((e) => (
                <EntryRow
                  key={e.id}
                  entry={e}
                  areaName={e.area_id ? (areaNames.get(e.area_id) ?? null) : null}
                  timeZone={snap.timezone}
                  waited={waitedMinutes(e.joined_at, nowMs)}
                  lastRank={lastRank}
                  busy={busy}
                  onAction={(a, row) => void onAction(a, row)}
                />
              ))}
            </ol>
          )}
          <p className="text-body-sm text-ink-muted">{copy.footnote}</p>
        </section>

        <aside
          aria-labelledby="queue-add"
          className={cn("h-fit rounded-card border border-line bg-surface p-5 lg:sticky lg:top-3")}
        >
          <h2 id="queue-add" className="text-heading font-semibold text-ink">
            {copy.walkIn.title}
          </h2>
          <p className="mb-4 text-body-sm text-ink-muted">{copy.walkIn.hint}</p>
          <WalkInForm
            areas={areas}
            maxParty={QUEUE_PARTY_MAX}
            preview={preview}
            onPreviewInput={(party, areaId) => setPreviewInput({ party, areaId })}
            onSubmit={onWalkIn}
            busy={busy}
          />
          <Button
            variant="ghost"
            size="block"
            className="mt-2 min-h-12"
            disabled={walkInLink === null}
            onClick={() => setDialog({ kind: "qr" })}
          >
            {copy.showQr}
          </Button>
        </aside>
      </div>

      {dialogEntry && (dialog?.kind === "call" || dialog?.kind === "seat") ? (
        <TableDialog
          slug={slug}
          entry={dialogEntry}
          mode={dialog.kind}
          timeZone={snap.timezone}
          onClose={() => setDialog(null)}
          onSubmit={(tableId, tableLabel) =>
            dialog.kind === "call"
              ? viaDialog(() =>
                  callEntry(slug, {
                    id: dialogEntry.id,
                    ...(tableId ? { table_id: tableId } : {}),
                  }),
                )
              : onSeat(dialogEntry, tableId, tableLabel)
          }
        />
      ) : null}
      {dialogEntry && dialog?.kind === "remove" ? (
        <RemoveDialog
          entry={dialogEntry}
          onClose={() => setDialog(null)}
          onSubmit={(reason) => viaDialog(() => removeEntry(slug, { id: dialogEntry.id, reason }))}
        />
      ) : null}
      {dialogEntry && dialog?.kind === "no_show" ? (
        <NoShowConfirmDialog
          entry={dialogEntry}
          onClose={() => setDialog(null)}
          onSubmit={() =>
            viaDialog(() => markNoShow(slug, { id: dialogEntry.id, confirmed: true }))
          }
        />
      ) : null}
      {dialog?.kind === "settings" && canSeeSettings && settings ? (
        <SettingsDialog settings={settings} onClose={() => setDialog(null)} onSubmit={onSettings} />
      ) : null}
      {dialog?.kind === "qr" && walkInLink ? (
        <Modal open onClose={() => setDialog(null)} title={copy.walkIn.qrTitle}>
          <div className="flex flex-col items-center gap-4 text-center">
            {walkInLink.link ? (
              <>
                <div
                  className="rounded-card border border-line p-2"
                  // literal white like the code itself: a dark theme must never tint a QR background
                  style={{ backgroundColor: QR_OPTIONS.color.light }}
                >
                  <TrackingQr url={walkInLink.link} alt={copy.walkIn.qrAlt(walkInLink.name)} />
                </div>
                <p className="text-body text-ink-muted">{copy.walkIn.qrBody}</p>
                <p
                  data-testid="tracking-link"
                  className="w-full break-all rounded-md bg-surface-sunken p-3 font-mono text-body-sm text-ink"
                >
                  {walkInLink.link}
                </p>
              </>
            ) : (
              <p role="alert" className="text-body font-medium text-danger-ink">
                <span aria-hidden="true">! </span>
                {copy.walkIn.qrNoLink}
              </p>
            )}
            <Button onClick={() => setDialog(null)}>{copy.walkIn.done}</Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
