"use client";

import { useState, type TextareaHTMLAttributes } from "react";
import { FieldError, Label } from "./Input";
import { cn } from "./cn";

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  /** Visible label (required: every field is labelled). `id` is required for the link. */
  label: string;
  id: string;
  error?: string;
  hint?: string;
  /** Show "used / max" under the field. Needs `maxLength`; ignored without it. */
  counter?: boolean;
};

/** Labelled multi-line input with optional hint, error and character counter. */
export function Textarea({
  label,
  id,
  error,
  hint,
  counter = false,
  className,
  required,
  rows = 4,
  maxLength,
  value,
  defaultValue,
  onChange,
  "aria-describedby": extraDescribedBy,
  ...rest
}: TextareaProps) {
  const [typed, setTyped] = useState(String(defaultValue ?? "").length);
  const used = value !== undefined ? String(value).length : typed;
  const showCounter = counter && maxLength !== undefined;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const counterId = `${id}-counter`;
  const describedBy = [
    error ? errorId : null,
    hint ? hintId : null,
    showCounter ? counterId : null,
    extraDescribedBy,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </Label>
      <textarea
        id={id}
        rows={rows}
        required={required}
        maxLength={maxLength}
        value={value}
        defaultValue={defaultValue}
        onChange={(e) => {
          setTyped(e.currentTarget.value.length);
          onChange?.(e);
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={cn(
          "min-h-[104px] rounded-field border bg-surface px-4 py-3 text-base text-ink placeholder:text-ink-subtle",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink",
          "disabled:cursor-not-allowed disabled:opacity-50",
          error ? "border-danger" : "border-line-strong",
          className,
        )}
        {...rest}
      />
      {hint ? (
        <p id={hintId} className="text-body-sm text-ink-subtle">
          {hint}
        </p>
      ) : null}
      {showCounter ? (
        <p id={counterId} className="text-body-sm text-ink-subtle tabular-nums">
          {used} / {maxLength}
        </p>
      ) : null}
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}
