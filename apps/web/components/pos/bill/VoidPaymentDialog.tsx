"use client";

import { MAX_VOID_REASON_LENGTH, type Payment, type TenantMoneyFormat } from "@repo/shared";
import { useId, useState, type FormEvent } from "react";
import { Button, FieldError, Label, Modal, PendingButton } from "@/components/ui";
import { BILL_COPY } from "@/lib/copy/pos";
import { formatMoney } from "@/lib/format/money";

/** Asks for the reason before voiding a payment (owner and manager). The reason is required. */
export function VoidPaymentDialog({
  payment,
  format,
  onClose,
  onConfirm,
}: {
  payment: Payment | null;
  format: TenantMoneyFormat;
  onClose: () => void;
  /** Resolves to an error message, or null on success (the dialog then closes). */
  onConfirm: (payment: Payment, reason: string) => Promise<string | null>;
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
    if (!payment) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setError(BILL_COPY.voidReasonMissing);
      return;
    }
    setBusy(true);
    const message = await onConfirm(payment, trimmed);
    setBusy(false);
    if (message) setError(message);
    else close();
  }

  return (
    <Modal open={payment !== null} onClose={close} title={BILL_COPY.voidTitle}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-body text-ink-muted">
          {payment ? BILL_COPY.voidBody(formatMoney(payment.amount_minor, format)) : null}
        </p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={fieldId}>{BILL_COPY.voidReason}</Label>
          <input
            id={fieldId}
            required
            maxLength={MAX_VOID_REASON_LENGTH}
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
            {BILL_COPY.voidKeep}
          </Button>
          <PendingButton
            type="submit"
            variant="danger"
            pending={busy}
            pendingLabel={BILL_COPY.pending.voidPayment}
          >
            {BILL_COPY.voidPayment}
          </PendingButton>
        </div>
      </form>
    </Modal>
  );
}
