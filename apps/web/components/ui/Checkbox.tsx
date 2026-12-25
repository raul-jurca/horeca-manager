import type { InputHTMLAttributes, ReactNode } from "react";
import { FieldError } from "./Input";
import { cn } from "./cn";

export type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  /** Visible label (required). `id` is required for the link. */
  label: ReactNode;
  id: string;
  hint?: string;
  error?: string;
};

/** A native checkbox in a 44px-high row; the whole label is the touch target. Works in forms without JS. */
export function Checkbox({
  label,
  id,
  hint,
  error,
  className,
  "aria-describedby": extraDescribedBy,
  ...rest
}: CheckboxProps) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : null, hint ? hintId : null, extraDescribedBy]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="flex min-h-11 items-center gap-3 text-body text-ink">
        <input
          id={id}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={cn(
            "focus-ring size-6 shrink-0 rounded-sm border accent-brand",
            "disabled:cursor-not-allowed disabled:opacity-50",
            error ? "border-danger" : "border-line-strong",
          )}
          {...rest}
        />
        <span>{label}</span>
      </label>
      {hint ? (
        <p id={hintId} className="pl-9 text-body-sm text-ink-subtle">
          {hint}
        </p>
      ) : null}
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}

export type CheckboxGroupProps = {
  /** Names the group (rendered as the fieldset legend). */
  legend: string;
  /** Needed for the hint and error ids. */
  id: string;
  hint?: string;
  error?: string;
  className?: string;
  children: ReactNode;
};

/** A fieldset with a legend around related `Checkbox`es; hint and error describe the whole group. */
export function CheckboxGroup({
  legend,
  id,
  hint,
  error,
  className,
  children,
}: CheckboxGroupProps) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(" ");
  return (
    <fieldset
      aria-describedby={describedBy || undefined}
      className={cn("flex min-w-0 flex-col gap-1", className)}
    >
      <legend className="mb-1 text-body-sm font-medium text-ink">{legend}</legend>
      {hint ? (
        <p id={hintId} className="text-body-sm text-ink-subtle">
          {hint}
        </p>
      ) : null}
      {children}
      <FieldError id={errorId}>{error}</FieldError>
    </fieldset>
  );
}
