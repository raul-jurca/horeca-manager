"use client";

import {
  QUEUE_AVG_TURN_MAX,
  QUEUE_AVG_TURN_MIN,
  QUEUE_CALL_TIMEOUT_MAX,
  QUEUE_MAX_PARTY_MAX,
  QUEUE_MAX_WAITING_MAX,
  type QueueSettings,
  type UpdateQueueSettingsInput,
} from "@repo/shared";
import { useId, useState, type FormEvent } from "react";
import { Button, Input, Modal } from "@/components/ui";
import { queueCopy } from "@/lib/copy/queue";
import { parseBounded } from "@/lib/domain/queue/staff-view";
import { Problem, type SubmitResult } from "./Dialogs";

const copy = queueCopy.staff.settings;

type NumberField = "max_waiting" | "max_party" | "avg_turn_minutes" | "call_timeout_minutes";

const FIELDS: { key: NumberField; label: string; min: number; max: number }[] = [
  { key: "max_waiting", label: copy.maxWaiting, min: 1, max: QUEUE_MAX_WAITING_MAX },
  { key: "max_party", label: copy.maxParty, min: 1, max: QUEUE_MAX_PARTY_MAX },
  {
    key: "avg_turn_minutes",
    label: copy.avgTurn,
    min: QUEUE_AVG_TURN_MIN,
    max: QUEUE_AVG_TURN_MAX,
  },
  { key: "call_timeout_minutes", label: copy.callTimeout, min: 1, max: QUEUE_CALL_TIMEOUT_MAX },
];

/**
 * The queue settings (spec 005 AC 10). The screen shows the button only to owner and manager; the action and the
 * database check the role again.
 */
export function SettingsDialog({
  settings,
  onClose,
  onSubmit,
}: {
  settings: QueueSettings;
  onClose: () => void;
  onSubmit: (input: UpdateQueueSettingsInput) => SubmitResult;
}) {
  const ids = useId();
  const [values, setValues] = useState<Record<NumberField, string>>(() => ({
    max_waiting: String(settings.max_waiting),
    max_party: String(settings.max_party),
    avg_turn_minutes: String(settings.avg_turn_minutes),
    call_timeout_minutes: String(settings.call_timeout_minutes),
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
      const n = parseBounded(values[f.key], f.min, f.max);
      if (n === null) next[f.key] = queueCopy.staff.settingsForm.range(f.min, f.max);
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
        <label className="flex min-h-11 items-center gap-3 text-body font-medium text-ink">
          <input
            type="checkbox"
            checked={accepting}
            onChange={(e) => setAccepting(e.target.checked)}
            className="size-6 accent-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          />
          {copy.accepting}
        </label>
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
        <Problem>{error}</Problem>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {queueCopy.staff.cancel}
          </Button>
          <Button type="submit" loading={busy}>
            {copy.save}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
