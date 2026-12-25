"use client";

import { RESERVATION_REASON_MAX } from "@repo/shared";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Button, FieldError, Input, Label, Modal } from "@/components/ui";
import { localDayString } from "@/lib/domain/reservations/day";
import { reservationsCopy } from "@/lib/copy/reservations";
import type { StaffReservationRow } from "@/lib/reservations/types";
import { SlotPicker, TablePicker, sameInstant } from "./Pickers";

const copy = reservationsCopy.staff;

/** Resolves to an error message to show in the dialog, or null on success (the parent then closes it). */
export type SubmitResult = Promise<string | null>;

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
        {copy.dialog.cancel}
      </Button>
      <Button type="submit" variant={variant} loading={busy} disabled={disabled}>
        {submitLabel}
      </Button>
    </div>
  );
}

function useSubmit(run: () => SubmitResult) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const message = await run();
    // On success the parent unmounts the dialog; only an error leaves it open.
    if (message !== null) {
      setError(message);
      setBusy(false);
    }
  }
  return { busy, error, setError, submit };
}

export function Problem({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-body font-medium text-danger-ink">
      <span aria-hidden="true">! </span>
      {children}
    </p>
  );
}

/** Decline and cancel: the reason is required and is sent to the guest. */
export function ReasonDialog({
  title,
  submitLabel,
  onClose,
  onSubmit,
}: {
  title: string;
  submitLabel: string;
  onClose: () => void;
  onSubmit: (reason: string) => SubmitResult;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const { busy, error, setError, submit } = useSubmit(() => onSubmit(reason.trim()));
  function handle(e: FormEvent) {
    e.preventDefault();
    if (!reason.trim()) {
      setFieldError(copy.dialog.reasonRequired);
      return;
    }
    setFieldError(null);
    setError(null);
    void submit(e);
  }
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={title}>
      <form onSubmit={handle} className="flex flex-col gap-3" noValidate>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id}>{copy.reasonLabel}</Label>
          <textarea
            id={id}
            rows={3}
            maxLength={RESERVATION_REASON_MAX}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? `${id}-error` : undefined}
            className="rounded-field border border-line-strong bg-surface p-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          />
          <FieldError id={`${id}-error`}>{fieldError}</FieldError>
        </div>
        <Problem>{error}</Problem>
        <Footer submitLabel={submitLabel} busy={busy} variant="danger" onClose={onClose} />
      </form>
    </Modal>
  );
}

/** Confirm a request or assign / change a table: only the free tables that fit are offered. */
export function TableDialog({
  slug,
  row,
  mode,
  onClose,
  onSubmit,
}: {
  slug: string;
  row: StaffReservationRow;
  mode: "confirm" | "assign";
  onClose: () => void;
  onSubmit: (tableId: string | null) => SubmitResult;
}) {
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  async function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (formBusy) return;
    const picked = new FormData(e.currentTarget).get("table");
    // No radio yet: the free tables are still loading (or none is free). Never send a blank choice.
    if (picked === null) {
      setFormError(copy.dialog.pickTable);
      return;
    }
    setFormBusy(true);
    setFormError(null);
    const message = await onSubmit(typeof picked === "string" && picked ? picked : null);
    if (message !== null) {
      setFormError(message);
      setFormBusy(false);
    }
  }
  const title =
    mode === "confirm"
      ? copy.dialog.confirmTitle
      : row.table_id
        ? copy.dialog.tableTitle
        : copy.dialog.assignTitle;
  return (
    <Modal open onClose={formBusy ? () => {} : onClose} title={title}>
      <form onSubmit={handle} className="flex flex-col gap-3">
        {mode === "confirm" ? (
          <p className="text-body text-ink-muted">{copy.dialog.confirmBody}</p>
        ) : null}
        <TablePicker
          slug={slug}
          startsAt={row.starts_at}
          party={row.party}
          excludeId={row.id}
          preferred={row.table_id}
        />
        <Problem>{formError}</Problem>
        <Footer
          submitLabel={mode === "confirm" ? copy.dialog.confirmSubmit : copy.dialog.tableSubmit}
          busy={formBusy}
          onClose={onClose}
        />
      </form>
    </Modal>
  );
}

/** Change the time and/or the party; the new values are checked against the staff availability. */
export function ChangeDialog({
  slug,
  row,
  timeZone,
  window,
  onClose,
  onSubmit,
}: {
  slug: string;
  row: StaffReservationRow;
  timeZone: string;
  window: { min: string; max: string };
  onClose: () => void;
  onSubmit: (change: { starts_at?: string; party?: number }) => SubmitResult;
}) {
  const ids = useId();
  const [partyText, setPartyText] = useState(String(row.party));
  const [day, setDay] = useState(() => localDayString(Date.parse(row.starts_at), timeZone));
  const [startsAt, setStartsAt] = useState<string | null>(row.starts_at);
  const party = /^\d+$/.test(partyText) && +partyText >= 1 && +partyText <= 99 ? +partyText : null;
  const [fieldError, setFieldError] = useState<string | null>(null);
  const dayOk = /^\d{4}-\d{2}-\d{2}$/.test(day);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function handle(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (party === null) return setFieldError(reservationsCopy.staff.form.partyInvalid);
    setFieldError(null);
    const change: { starts_at?: string; party?: number } = {};
    if (startsAt && !sameInstant(startsAt, row.starts_at)) change.starts_at = startsAt;
    if (party !== row.party) change.party = party;
    if (change.starts_at === undefined && change.party === undefined) {
      return setError(copy.dialog.changeNothing);
    }
    setBusy(true);
    const message = await onSubmit(change);
    if (message !== null) {
      setError(message);
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={busy ? () => {} : onClose} title={copy.dialog.changeTitle}>
      <form onSubmit={handle} className="flex flex-col gap-3" noValidate>
        <Input
          id={`${ids}-party`}
          label={copy.form.party}
          type="number"
          inputMode="numeric"
          min={1}
          max={99}
          value={partyText}
          onChange={(e) => {
            setPartyText(e.target.value);
            setStartsAt(null); // the times were counted for the old party
          }}
          error={fieldError ?? undefined}
        />
        <Input
          id={`${ids}-day`}
          label={copy.form.day}
          type="date"
          min={window.min}
          max={window.max}
          value={day}
          onChange={(e) => {
            setDay(e.target.value);
            setStartsAt(null);
          }}
        />
        {dayOk ? (
          <SlotPicker
            slug={slug}
            day={day}
            party={party}
            excludeId={row.id}
            value={startsAt}
            onChange={setStartsAt}
          />
        ) : null}
        <Problem>{error}</Problem>
        <Footer submitLabel={copy.dialog.changeSubmit} busy={busy} onClose={onClose} />
      </form>
    </Modal>
  );
}
