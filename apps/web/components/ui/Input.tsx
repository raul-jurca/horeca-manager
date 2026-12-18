import type { InputHTMLAttributes, LabelHTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

export function Label({ className, ...rest }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("text-body-sm font-medium text-ink", className)} {...rest} />;
}

/** Error text tied to a field via `aria-describedby`; announced when it appears. */
export function FieldError({ id, children }: { id: string; children?: ReactNode }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="text-body-sm font-medium text-danger-ink">
      <span aria-hidden="true">! </span>
      {children}
    </p>
  );
}

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  /** Visible label (required: every input is labelled). */
  label: string;
  error?: string;
  hint?: string;
};

/** Labelled text input with optional hint and error. `id` is required for the label link. */
export function Input({ label, error, hint, id, className, required, ...rest }: InputProps) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>
        {label}
        {required ? <span aria-hidden="true"> *</span> : null}
      </Label>
      <input
        id={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={cn(
          "min-h-[52px] rounded-field border bg-surface px-4 text-base text-ink placeholder:text-ink-subtle",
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
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}
