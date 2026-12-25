import type { ReactNode } from "react";
import { Button, type ButtonProps } from "./Button";
import { cn } from "./cn";

/**
 * A submit or action button for a pending server call (spec 014 AC 7): while `pending` it shows `pendingLabel`, is
 * disabled and keeps its width. Both labels are laid in one grid cell, so the button is as wide as the longer one
 * and the hidden one is `invisible` and `aria-hidden`, so only the current label is the button's name. No spinner: the label says it.
 */
export function PendingButton({
  pending,
  pendingLabel,
  children,
  disabled,
  className,
  ...rest
}: Omit<ButtonProps, "loading" | "children"> & {
  pending: boolean;
  pendingLabel: string;
  /** The idle label. */
  children: ReactNode;
}) {
  return (
    <Button
      {...rest}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={className}
    >
      <span className="inline-grid">
        <span
          aria-hidden={pending || undefined}
          className={cn("col-start-1 row-start-1", pending && "invisible")}
        >
          {children}
        </span>
        <span
          aria-hidden={!pending}
          className={cn("col-start-1 row-start-1", !pending && "invisible")}
        >
          {pendingLabel}
        </span>
      </span>
    </Button>
  );
}
