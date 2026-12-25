"use client";

import type { OrderLine } from "@repo/shared";
import { useId, useState, type FormEvent } from "react";
import { Button, FieldError, Label, Modal, PendingButton } from "@/components/ui";

const MAX_REASON = 200; // mirrors MAX_VOID_REASON_LENGTH in packages/shared

/** Asks for the reason before voiding a sent line. The reason is required. */
export function VoidDialog({
  line,
  onClose,
  onConfirm,
}: {
  line: OrderLine | null;
  onClose: () => void;
  /** Resolves to an error message, or null on success (the dialog then closes). */
  onConfirm: (line: OrderLine, reason: string) => Promise<string | null>;
}) {
  const fieldId = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setReason("");
    setError(null);
    onClose();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!line) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setError("Enter a reason.");
      return;
    }
    setBusy(true);
    const message = await onConfirm(line, trimmed);
    setBusy(false);
    if (message) setError(message);
    else close();
  }

  return (
    <Modal open={line !== null} onClose={close} title="Void item">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-body text-ink-muted">
          {line ? `${line.quantity} × ${line.name} stays on the order, struck through.` : null}
        </p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={fieldId}>Reason (required)</Label>
          <input
            id={fieldId}
            required
            maxLength={MAX_REASON}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${fieldId}-error` : undefined}
            className="min-h-12 rounded-field border border-line-strong bg-surface px-4 text-base text-ink focus-ring [--focus-gap:var(--hm-surface-raised)]"
          />
          <FieldError id={`${fieldId}-error`}>{error}</FieldError>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={close}>
            Keep item
          </Button>
          <PendingButton type="submit" variant="danger" pending={busy} pendingLabel="Voiding…">
            Void item
          </PendingButton>
        </div>
      </form>
    </Modal>
  );
}
