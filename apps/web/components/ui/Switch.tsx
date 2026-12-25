import type { InputHTMLAttributes } from "react";
import { cn } from "./cn";

export type SwitchProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "role"> & {
  /** Visible label (required). `id` is required for the link. */
  label: string;
  id: string;
  /** Words shown next to the track, so state is never colour or position alone. */
  onText?: string;
  offText?: string;
};

/**
 * An on/off setting. A native checkbox with `role="switch"`: it submits with a form, is controlled or uncontrolled,
 * and needs no JS; the On/Off word follows the checked state in CSS.
 */
export function Switch({
  label,
  id,
  onText = "On",
  offText = "Off",
  className,
  ...rest
}: SwitchProps) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "inline-flex min-h-11 cursor-pointer items-center gap-3 text-body text-ink",
        className,
      )}
    >
      <input id={id} type="checkbox" role="switch" className="peer sr-only" {...rest} />
      <span
        aria-hidden="true"
        className={cn(
          "relative h-7 w-12 shrink-0 rounded-pill border border-line-strong bg-surface-sunken transition-colors",
          "peer-checked:border-brand peer-checked:bg-brand",
          "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-ink",
          "peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
          "after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-pill after:bg-ink-muted after:transition-transform",
          "peer-checked:after:translate-x-5 peer-checked:after:bg-on-brand motion-reduce:after:transition-none",
        )}
      />
      <span>{label}</span>
      <span
        aria-hidden="true"
        className="text-body-sm font-medium text-ink-muted peer-checked:[&>[data-off]]:hidden [&>[data-on]]:hidden peer-checked:[&>[data-on]]:inline"
      >
        <span data-on>{onText}</span>
        <span data-off>{offText}</span>
      </span>
    </label>
  );
}
