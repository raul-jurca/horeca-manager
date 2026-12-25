"use client";

import {
  RESERVATION_AUTO_CONFIRM_MAX_MAX,
  RESERVATION_DURATION_MAX,
  RESERVATION_DURATION_MIN,
  RESERVATION_HORIZON_DAYS_MAX,
  RESERVATION_MAX_PARTY_MAX,
  RESERVATION_MIN_LEAD_MAX,
  type ReservationSettings,
  type UpdateReservationSettingsInput,
} from "@repo/shared";
import { useId, useState, type FormEvent } from "react";
import { Button, Input, Modal } from "@/components/ui";
import { reservationsCopy } from "@/lib/copy/reservations";
import type { SubmitResult } from "./Dialogs";

const copy = reservationsCopy.staff.settingsForm;

type NumberField = "duration" | "min_lead" | "horizon_days" | "max_party" | "auto_confirm_max";

const FIELDS: { key: NumberField; label: string; min: number; max: number }[] = [
  {
    key: "duration",
    label: copy.duration,
    min: RESERVATION_DURATION_MIN,
    max: RESERVATION_DURATION_MAX,
  },
  { key: "min_lead", label: copy.minLead, min: 0, max: RESERVATION_MIN_LEAD_MAX },
  { key: "horizon_days", label: copy.horizonDays, min: 1, max: RESERVATION_HORIZON_DAYS_MAX },
  { key: "max_party", label: copy.maxParty, min: 1, max: RESERVATION_MAX_PARTY_MAX },
  {
    key: "auto_confirm_max",
    label: copy.autoConfirmMax,
    min: 0,
    max: RESERVATION_AUTO_CONFIRM_MAX_MAX,
  },
];

/** The booking settings, for owners and managers (the page decides who sees it; the database checks again). */
export function SettingsDialog({
  settings,
  onClose,
  onSubmit,
}: {
  settings: ReservationSettings;
  onClose: () => void;
  onSubmit: (input: UpdateReservationSettingsInput) => SubmitResult;
}) {
  const ids = useId();
  const [values, setValues] = useState<Record<NumberField, string>>(() => ({
    duration: String(settings.duration),
    min_lead: String(settings.min_lead),
    horizon_days: String(settings.horizon_days),
    max_party: String(settings.max_party),
    auto_confirm_max: String(settings.auto_confirm_max),
  }));
  const [accepting, setAccepting] = useState(settings.accepting);
  const [errors, setErrors] = useState<Partial<Record<NumberField, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handle(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const next: Partial<Record<NumberField, string>> = {};
    const parsed: Partial<Record<NumberField, number>> = {};
    for (const f of FIELDS) {
      const text = values[f.key].trim();
      const n = /^\d+$/.test(text) ? Number(text) : NaN;
      if (!Number.isInteger(n) || n < f.min || n > f.max) next[f.key] = copy.range(f.min, f.max);
      else parsed[f.key] = n;
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    const message = await onSubmit({ ...(parsed as Record<NumberField, number>), accepting });
    if (message !== null) {
      setError(message);
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={busy ? () => {} : onClose} title={copy.title}>
      <form onSubmit={handle} className="flex flex-col gap-3" noValidate>
        {FIELDS.map((f) => (
          <Input
            key={f.key}
            id={`${ids}-${f.key}`}
            label={f.label}
            type="text"
            inputMode="numeric"
            value={values[f.key]}
            onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            error={errors[f.key]}
          />
        ))}
        <label className="flex min-h-11 items-center gap-3 text-body text-ink">
          <input
            type="checkbox"
            checked={accepting}
            onChange={(e) => setAccepting(e.target.checked)}
            className="size-6 accent-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          />
          {copy.accepting}
        </label>
        {error ? (
          <p role="alert" className="text-body font-medium text-danger-ink">
            <span aria-hidden="true">! </span>
            {error}
          </p>
        ) : null}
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
