"use client";

import { PAYMENT_METHODS, type PaymentMethod, type TenantMoneyFormat } from "@repo/shared";
import { useId, useState } from "react";
import { FieldError, PendingButton, cn } from "@/components/ui";
import { BILL_COPY } from "@/lib/copy/pos";
import { cashChange } from "@/lib/domain/bill";
import { resolveTip } from "@/lib/domain/tip";
import { formatMoney, parseMoneyInput } from "@/lib/format/money";
import { NO_TIP, TipControl, type TipState } from "./TipControl";

/**
 * One payment form for all three ways of paying (rest, an equal part, items): method, tip, cash received
 * with the change, and the button "Pay <amount + tip>". It never computes the amount: the caller passes
 * what is being paid, and `onPay` gets the method and the tip.
 */
export function PaymentForm({
  amountMinor,
  format,
  busy,
  paying = false,
  onPay,
}: {
  amountMinor: number;
  format: TenantMoneyFormat;
  /** Any write is in flight: the button is disabled. */
  busy: boolean;
  /** This payment is the write in flight: the button shows its pending label. */
  paying?: boolean;
  onPay: (payment: { method: PaymentMethod; tipMinor: number }) => void;
}) {
  const id = useId();
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [tip, setTip] = useState<TipState>(NO_TIP);
  const [received, setReceived] = useState("");

  const tipResult = resolveTip(tip.choice, tip.custom, amountMinor, format, format.currency);
  const tipMinor = tipResult.ok ? tipResult.tipMinor : 0;
  const money = (m: number) => formatMoney(m, format);

  let cash: { change: number } | { error: string } | null = null;
  if (method === "cash" && received.trim() !== "") {
    const parsed = parseMoneyInput(received, format, format.currency);
    if (!parsed.ok) cash = { error: BILL_COPY.tipInvalid };
    else {
      const change = cashChange(parsed.minor, amountMinor, tipMinor);
      cash = change === null ? { error: BILL_COPY.cashTooLow } : { change };
    }
  }
  const invalid = !tipResult.ok || (cash !== null && "error" in cash) || amountMinor <= 0;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid && !busy) onPay({ method, tipMinor });
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="text-body-sm font-medium text-ink">{BILL_COPY.method}</legend>
        <div className="grid grid-cols-3 gap-2">
          {PAYMENT_METHODS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={method === m}
              onClick={() => setMethod(m)}
              className={cn(
                "inline-flex min-h-11 items-center justify-center rounded-pill border px-2 text-body font-medium focus-ring [--focus-gap:var(--hm-surface)]",
                method === m
                  ? "border-ink bg-ink text-canvas"
                  : "border-line-strong bg-surface text-ink hover:bg-surface-sunken",
              )}
            >
              {BILL_COPY.methods[m]}
            </button>
          ))}
        </div>
      </fieldset>

      <TipControl value={tip} onChange={setTip} amountMinor={amountMinor} format={format} />

      {method === "cash" ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-received`} className="text-body-sm font-medium text-ink">
            {BILL_COPY.cashReceived}
          </label>
          <input
            id={`${id}-received`}
            inputMode="decimal"
            autoComplete="off"
            value={received}
            onChange={(e) => setReceived(e.target.value)}
            aria-invalid={cash && "error" in cash ? true : undefined}
            aria-describedby={`${id}-received-note`}
            className="min-h-12 rounded-field border border-line-strong bg-surface px-4 font-mono text-base text-ink focus-ring [--focus-gap:var(--hm-surface)]"
          />
          <div id={`${id}-received-note`}>
            {cash && "error" in cash ? (
              <FieldError id={`${id}-received-error`}>{cash.error}</FieldError>
            ) : cash ? (
              <p className="tn font-mono text-price text-ink" role="status">
                {BILL_COPY.cashChange(money(cash.change))}
              </p>
            ) : (
              <p className="text-body-sm text-ink-subtle">{BILL_COPY.receivedHint}</p>
            )}
          </div>
        </div>
      ) : null}

      <PendingButton
        type="submit"
        size="lg"
        disabled={invalid || busy}
        pending={paying}
        pendingLabel={BILL_COPY.pending.pay}
      >
        {BILL_COPY.payButton(money(amountMinor + tipMinor))}
      </PendingButton>
    </form>
  );
}
