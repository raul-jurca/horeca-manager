"use client";

import { QUEUE_REASON_MAX, type QueueFreeTable } from "@repo/shared";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { getQueueFreeTablesAction } from "@/app/r/[tenant]/pos/queue/actions";
import { Button, FieldError, Label, Modal, cn } from "@/components/ui";
import { queueCopy } from "@/lib/copy/queue";
import { defaultTableId, orderTablesForEntry } from "@/lib/domain/queue/staff-view";
import { formatClock } from "@/lib/domain/reservations/staff-view";
import { safeCall } from "@/lib/queue/safe-call";
import type { StaffQueueEntry } from "@/lib/queue/types";

const copy = queueCopy.staff;

/** Resolves to an error message to show in the dialog, or null on success (the parent then closes it). */
export type SubmitResult = Promise<string | null>;

export function Problem({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-body font-medium text-danger-ink">
      <span aria-hidden="true">! </span>
      {children}
    </p>
  );
}

function Footer({
  submitLabel,
  busy,
  disabled,
  variant = "primary",
  onClose,
}: {
  submitLabel: string;
  busy: boolean;
  disabled?: boolean;
  variant?: "primary" | "danger";
  onClose: () => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap justify-end gap-2">
      <Button variant="outline" onClick={onClose} disabled={busy}>
        {copy.cancel}
      </Button>
      <Button type="submit" variant={variant} loading={busy} disabled={disabled}>
        {submitLabel}
      </Button>
    </div>
  );
}

/** Busy flag and error text around one submit; on success the parent unmounts the dialog. */
function useSubmit(run: () => SubmitResult) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const message = await run();
    if (message !== null) {
      setError(message);
      setBusy(false);
    }
  }
  return { busy, error, submit };
}

type Tables =
  | { status: "loading" }
  | { status: "ready"; tables: QueueFreeTable[] }
  | { status: "error"; message: string };

/**
 * Free tables that fit the party, through the Server Action; an answer for another party (or an older reload) is
 * dropped. Bump `reloadKey` to fetch again, e.g. after a table turned out to be taken.
 */
function useFreeTables(slug: string, party: number, reloadKey: number): Tables {
  const key = `${party}:${reloadKey}`;
  const [state, setState] = useState<{ key: string; res: Tables } | null>(null);
  useEffect(() => {
    let stale = false;
    void safeCall(() => getQueueFreeTablesAction(slug, { party })).then((res) => {
      if (stale) return;
      setState({
        key,
        res: res.ok
          ? { status: "ready", tables: res.data }
          : { status: "error", message: res.error.message },
      });
    });
    return () => {
      stale = true;
    };
  }, [slug, party, key]);
  return state?.key === key ? state.res : { status: "loading" };
}

const choice = cn(
  "flex min-h-14 min-w-20 cursor-pointer flex-col items-center justify-center rounded-md border border-line-strong bg-surface px-3 py-1 text-body font-medium text-ink",
  "peer-checked:border-brand peer-checked:bg-brand-soft peer-checked:text-brand-ink peer-checked:ring-2 peer-checked:ring-brand",
  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-ink",
);

function TableChoices({
  tables,
  selected,
  onSelect,
  timeZone,
  withNone,
}: {
  tables: QueueFreeTable[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  timeZone: string;
  withNone: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {withNone ? (
        <label className="relative">
          <input
            type="radio"
            name="table"
            value=""
            checked={selected === null}
            onChange={() => onSelect(null)}
            className="peer sr-only"
          />
          <span className={choice}>{copy.callNoTable}</span>
        </label>
      ) : null}
      {tables.map((t) => (
        <label key={t.table_id} className="relative">
          <input
            type="radio"
            name="table"
            value={t.table_id}
            checked={selected === t.table_id}
            onChange={() => onSelect(t.table_id)}
            className="peer sr-only"
          />
          <span className={choice}>
            <span className="tn">{copy.tableOf(t.label)}</span>
            <span className="text-body-sm font-normal">{copy.tableSeats(t.seats)}</span>
            {t.reserved_at ? (
              <span className="tn text-body-sm font-normal text-info-ink">
                {copy.reservedAt(formatClock(t.reserved_at, timeZone))}
              </span>
            ) : null}
          </span>
        </label>
      ))}
    </div>
  );
}

/**
 * Call (the table is optional) or Seat (a table is required): the free tables that fit, the group's preferred
 * area first. Reserved tables show "Reserved hh:mm" and can still be picked.
 */
export function TableDialog({
  slug,
  entry,
  mode,
  timeZone,
  onClose,
  onSubmit,
}: {
  slug: string;
  entry: StaffQueueEntry;
  mode: "call" | "seat";
  timeZone: string;
  onClose: () => void;
  /** The chosen table and its label (null: no table). */
  onSubmit: (tableId: string | null, tableLabel: string | null) => SubmitResult;
}) {
  const [reloadKey, setReloadKey] = useState(0);
  const res = useFreeTables(slug, entry.party, reloadKey);
  const ordered = res.status === "ready" ? orderTablesForEntry(res.tables, entry.area_id) : [];
  // `undefined`: the user has not chosen yet, so the default applies
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const selected =
    picked !== undefined
      ? picked
      : mode === "seat" || entry.table_id
        ? defaultTableId(ordered, entry.table_id)
        : null;
  const { busy, error, submit } = useSubmit(async () => {
    const label = ordered.find((t) => t.table_id === selected)?.label ?? null;
    const message = await onSubmit(selected, label);
    if (message !== null) {
      // the list may be out of date (the table was just taken): fetch it again and choose anew
      setReloadKey((k) => k + 1);
      setPicked(undefined);
    }
    return message;
  });
  const title = mode === "call" ? copy.callTitle(entry.name) : copy.seatTitle(entry.name);
  const noTable = res.status === "ready" && ordered.length === 0;
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={title}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <p className="text-body text-ink-muted">
          {mode === "call" ? copy.callBody : copy.seatBody}
        </p>
        <fieldset className="flex flex-col gap-2" aria-busy={res.status === "loading"}>
          <legend className="mb-1 text-body-sm font-medium text-ink">{copy.tableLegend}</legend>
          {res.status === "loading" ? (
            <p role="status" className="text-body-sm text-ink-muted">
              {copy.tablesLoading}
            </p>
          ) : res.status === "error" ? (
            <Problem>{res.message}</Problem>
          ) : noTable && mode === "seat" ? (
            <p role="alert" className="text-body font-medium text-danger-ink">
              <span aria-hidden="true">! </span>
              {copy.noFreeTable}
            </p>
          ) : (
            <TableChoices
              tables={ordered}
              selected={selected}
              onSelect={setPicked}
              timeZone={timeZone}
              withNone={mode === "call"}
            />
          )}
        </fieldset>
        <Problem>{error}</Problem>
        <Footer
          submitLabel={mode === "call" ? copy.callSubmit : copy.seatSubmit}
          busy={busy}
          disabled={mode === "seat" && selected === null}
          onClose={onClose}
        />
      </form>
    </Modal>
  );
}

/** Remove: the reason is required and is kept in the queue's event log. */
export function RemoveDialog({
  entry,
  onClose,
  onSubmit,
}: {
  entry: StaffQueueEntry;
  onClose: () => void;
  onSubmit: (reason: string) => SubmitResult;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const { busy, error, submit } = useSubmit(() => onSubmit(reason.trim()));
  function handle(e: FormEvent) {
    if (!reason.trim()) {
      e.preventDefault();
      setFieldError(copy.reasonRequired);
      return;
    }
    setFieldError(null);
    void submit(e);
  }
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={copy.removeTitle(entry.name)}>
      <form onSubmit={handle} className="flex flex-col gap-3" noValidate>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id}>{copy.removeReason}</Label>
          <textarea
            id={id}
            rows={3}
            maxLength={QUEUE_REASON_MAX}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? `${id}-error` : undefined}
            className="rounded-field border border-line-strong bg-surface p-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          />
          <FieldError id={`${id}-error`}>{fieldError}</FieldError>
        </div>
        <Problem>{error}</Problem>
        <Footer submitLabel={copy.removeSubmit} busy={busy} variant="danger" onClose={onClose} />
      </form>
    </Modal>
  );
}

/** Shown when the server said `too_early`: the call timeout has not passed, so staff must confirm. */
export function NoShowConfirmDialog({
  entry,
  onClose,
  onSubmit,
}: {
  entry: StaffQueueEntry;
  onClose: () => void;
  onSubmit: () => SubmitResult;
}) {
  const { busy, error, submit } = useSubmit(onSubmit);
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={copy.noShowTitle(entry.name)}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <p className="text-body text-ink-muted">{copy.noShowConfirm}</p>
        <Problem>{error}</Problem>
        <Footer submitLabel={copy.noShowSubmit} busy={busy} variant="danger" onClose={onClose} />
      </form>
    </Modal>
  );
}
