import type { ReactNode, SelectHTMLAttributes } from "react";
import { FieldError, Label } from "./Input";
import { cn } from "./cn";

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  /** Visible label (required: every field is labelled). `id` is required for the link. */
  label: string;
  id: string;
  error?: string;
  hint?: string;
  /** The `<option>` / `<optgroup>` elements. */
  children: ReactNode;
};

/**
 * A labelled native `<select>` with the same size and states as `Input`. Controlled (`value` + `onChange`) or
 * uncontrolled (`defaultValue`), like the element itself.
 */
export function Select({
  label,
  id,
  error,
  hint,
  className,
  required,
  children,
  "aria-describedby": extraDescribedBy,
  ...rest
}: SelectProps) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [error ? errorId : null, hint ? hintId : null, extraDescribedBy]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </Label>
      <select
        id={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={cn(
          "min-h-[52px] rounded-field border bg-surface px-4 text-base text-ink",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink",
          "disabled:cursor-not-allowed disabled:opacity-50",
          error ? "border-danger" : "border-line-strong",
          className,
        )}
        {...rest}
      >
        {children}
      </select>
      {hint ? (
        <p id={hintId} className="text-body-sm text-ink-subtle">
          {hint}
        </p>
      ) : null}
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}
