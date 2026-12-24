"use client";

import { MAX_TIP_MINOR, type TenantMoneyFormat } from "@repo/shared";
import { useId } from "react";
import { FieldError, cn } from "@/components/ui";
import { BILL_COPY } from "@/lib/copy/pos";
import { resolveTip, type TipChoice } from "@/lib/domain/tip";
import { formatMoney } from "@/lib/format/money";

export type TipState = { choice: TipChoice; custom: string };
export const NO_TIP: TipState = { choice: "none", custom: "" };

const CHOICES: { id: TipChoice; label: string }[] = [
  { id: "none", label: BILL_COPY.tipChoices.none },
  { id: "five", label: BILL_COPY.tipChoices.five },
  { id: "ten", label: BILL_COPY.tipChoices.ten },
  { id: "custom", label: BILL_COPY.tipChoices.custom },
];

/**
 * Tip choices on every payment form (amendment 5): None, 5%, 10% and Custom. The percentages are
 * computed from `amountMinor`, so they follow it after a refresh; Custom stays as typed.
 */
export function TipControl({
  value,
  onChange,
  amountMinor,
  format,
}: {
  value: TipState;
  onChange: (next: TipState) => void;
  amountMinor: number;
  format: TenantMoneyFormat;
}) {
  const id = useId();
  const result = resolveTip(value.choice, value.custom, amountMinor, format, format.currency);
  const error = result.ok
    ? null
    : result.reason === "too_high"
      ? BILL_COPY.tipTooHigh(formatMoney(MAX_TIP_MINOR, format))
      : BILL_COPY.tipInvalid;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-body-sm font-medium text-ink">{BILL_COPY.tipFor}</legend>
      <div className="grid grid-cols-4 gap-2">
        {CHOICES.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={value.choice === c.id}
            onClick={() => onChange({ ...value, choice: c.id })}
            className={cn(
              "inline-flex min-h-11 items-center justify-center rounded-pill border px-2 text-body font-medium focus-ring [--focus-gap:var(--hm-surface)]",
              value.choice === c.id
                ? "border-ink bg-ink text-canvas"
                : "border-line-strong bg-surface text-ink hover:bg-surface-sunken",
            )}
          >
            {c.label}
          </button>
        ))}
      </div>
      {value.choice === "custom" ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-custom`} className="text-body-sm font-medium text-ink">
            {BILL_COPY.tipChoices.custom}
          </label>
          <input
            id={`${id}-custom`}
            inputMode="decimal"
            autoComplete="off"
            value={value.custom}
            onChange={(e) => onChange({ ...value, custom: e.target.value })}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            className="min-h-12 rounded-field border border-line-strong bg-surface px-4 font-mono text-base text-ink focus-ring [--focus-gap:var(--hm-surface)]"
          />
          <FieldError id={`${id}-error`}>{error}</FieldError>
        </div>
      ) : null}
      {result.ok && value.choice !== "none" ? (
        <p className="tn text-body-sm text-ink-muted">
          {BILL_COPY.tipShown(formatMoney(result.tipMinor, format))}
        </p>
      ) : null}
    </fieldset>
  );
}
