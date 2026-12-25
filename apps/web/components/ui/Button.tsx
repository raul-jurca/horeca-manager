import type { ComponentProps } from "react";
import { cn } from "./cn";
import { SpinnerIcon } from "./icons";

export type ButtonVariant = "primary" | "dark" | "outline" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "block" | "icon";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-brand text-on-brand hover:bg-brand-hover",
  dark: "bg-ink text-canvas hover:opacity-90",
  outline: "border border-line-strong bg-surface text-ink hover:bg-surface-sunken",
  ghost: "bg-transparent text-ink-muted hover:bg-surface-sunken hover:text-ink",
  danger: "bg-danger text-on-danger hover:opacity-90",
};

// Every size is at least 44px tall (touch target).
const sizes: Record<ButtonSize, string> = {
  sm: "min-h-11 px-4 text-body-sm rounded-pill",
  md: "min-h-12 px-[22px] text-body rounded-pill",
  lg: "min-h-14 px-[26px] text-base rounded-pill",
  block: "min-h-[58px] w-full px-6 text-base rounded-2xl",
  icon: "size-11 rounded-pill",
};

/** Class string for Button styling; reuse on `<Link>` / `<a>` that must look like a button. */
export function buttonClasses({
  variant = "primary",
  size = "md",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  return cn(
    "inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap transition-colors",
    "focus-ring",
    "disabled:cursor-not-allowed disabled:opacity-50",
    variants[variant],
    sizes[size],
    className,
  );
}

/** `ComponentProps` (not `ButtonHTMLAttributes`) so a caller can pass `ref` (React 19: a ref is a prop). */
export type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner, sets `aria-busy` and blocks clicks. */
  loading?: boolean;
};

export function Button({
  variant,
  size,
  loading = false,
  disabled,
  className,
  type = "button",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, className })}
      {...rest}
    >
      {loading ? <SpinnerIcon size={18} /> : null}
      {children}
    </button>
  );
}
