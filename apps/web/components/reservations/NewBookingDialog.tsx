"use client";

import {
  RESERVATION_NAME_MAX,
  RESERVATION_NOTE_MAX,
  staffBookingInputSchema,
  type StaffBookingInput,
} from "@repo/shared";
import { useId, useState, type FormEvent } from "react";
import { Button, FieldError, Input, Label, Modal } from "@/components/ui";
import { reservationsCopy } from "@/lib/copy/reservations";
import { SlotPicker, TablePicker } from "./Pickers";
import { Problem, type SubmitResult } from "./Dialogs";

const copy = reservationsCopy.staff.form;

type Field = "party" | "time" | "name" | "phone" | "email" | "note";

/**
 * A booking taken by phone: the guest form's fields (the phone is required), the times from the staff
 * availability for the day and party, and an optional table (default: the smallest free one).
 */
export function NewBookingDialog({
  slug,
  window,
  onClose,
  onSubmit,
}: {
  slug: string;
  window: { min: string; max: string };
  onClose: () => void;
  onSubmit: (input: StaffBookingInput) => SubmitResult;
}) {
  const ids = useId();
  const [partyText, setPartyText] = useState("2");
  const [day, setDay] = useState(window.min);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [channel, setChannel] = useState<"email" | "phone">("phone");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const party = /^\d+$/.test(partyText) && +partyText >= 1 && +partyText <= 99 ? +partyText : null;
  const dayOk = /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= window.min && day <= window.max;

  async function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const picked = new FormData(e.currentTarget).get("table");
    const parsed = staffBookingInputSchema.safeParse({
      starts_at: startsAt ?? "",
      party: party ?? 0,
      name,
      phone,
      email: email.trim() || null,
      channel,
      note: note.trim() || null,
      table_id: typeof picked === "string" && picked ? picked : null,
    });
    if (!parsed.success || startsAt === null) {
      const next: Partial<Record<Field, string>> = {};
      if (startsAt === null) next.time = copy.pickTime;
      for (const issue of parsed.success ? [] : parsed.error.issues) {
        const key = issue.path[0];
        if (key === "party") next.party ??= copy.partyInvalid;
        else if (key === "name") next.name ??= copy.nameRequired;
        else if (key === "phone") next.phone ??= phone.trim() ? issue.message : copy.phoneRequired;
        else if (key === "email") next.email ??= email.trim() ? issue.message : copy.emailRequired;
        else if (key === "note") next.note ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    const message = await onSubmit(parsed.data);
    if (message !== null) {
      setError(message);
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={busy ? () => {} : onClose} title={copy.title}>
      <form onSubmit={handle} className="flex flex-col gap-3" noValidate>
        <div className="grid grid-cols-2 gap-3">
          <Input
            id={`${ids}-party`}
            label={copy.party}
            type="number"
            inputMode="numeric"
            min={1}
            max={99}
            value={partyText}
            onChange={(e) => {
              setPartyText(e.target.value);
              setStartsAt(null); // the times were counted for the old party
            }}
            error={errors.party}
          />
          <Input
            id={`${ids}-day`}
            label={copy.day}
            type="date"
            min={window.min}
            max={window.max}
            value={day}
            onChange={(e) => {
              setDay(e.target.value);
              setStartsAt(null);
            }}
          />
        </div>
        {dayOk ? (
          <SlotPicker
            slug={slug}
            day={day}
            party={party}
            value={startsAt}
            onChange={(v) => setStartsAt(v)}
          />
        ) : null}
        <FieldError id={`${ids}-time-error`}>{errors.time}</FieldError>
        <TablePicker slug={slug} startsAt={startsAt} party={party} withAuto />
        <Input
          id={`${ids}-name`}
          label={copy.name}
          autoComplete="off"
          maxLength={RESERVATION_NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
        />
        <Input
          id={`${ids}-phone`}
          label={copy.phone}
          type="tel"
          autoComplete="off"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={errors.phone}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-body-sm font-medium text-ink">{copy.channel}</legend>
          <div className="flex gap-2">
            {(["phone", "email"] as const).map((c) => (
              <label key={c} className="relative">
                <input
                  type="radio"
                  name={`${ids}-channel`}
                  className="peer sr-only"
                  checked={channel === c}
                  onChange={() => setChannel(c)}
                />
                <span className="inline-flex min-h-11 items-center rounded-pill border border-line-strong bg-surface px-4 text-body font-medium text-ink peer-checked:border-ink peer-checked:bg-ink peer-checked:text-canvas peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-ink">
                  {c === "email" ? copy.channelEmail : copy.channelPhone}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <Input
          id={`${ids}-email`}
          label={channel === "email" ? copy.email : copy.emailOptional}
          type="email"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
        />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-note`}>{copy.note}</Label>
          <textarea
            id={`${ids}-note`}
            rows={2}
            maxLength={RESERVATION_NOTE_MAX}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="rounded-field border border-line-strong bg-surface p-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          />
          <FieldError id={`${ids}-note-error`}>{errors.note}</FieldError>
        </div>
        <Problem>{error}</Problem>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {reservationsCopy.staff.dialog.cancel}
          </Button>
          <Button type="submit" loading={busy}>
            {copy.submit}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
