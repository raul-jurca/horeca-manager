import type { ReactNode } from "react";
import { cn } from "./cn";

export type TabItem = {
  id: string;
  label: string;
  /** Shown after the label, for example a lock icon with an `sr-only` "(Full plan)". */
  suffix?: ReactNode;
};

export const listClass = "flex gap-0.5 rounded-pill border border-line bg-surface p-1";
export const tabClass = (current: boolean) =>
  cn(
    "focus-ring inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-pill px-4 text-label font-medium whitespace-nowrap",
    "disabled:cursor-not-allowed disabled:opacity-50",
    current ? "bg-brand text-on-brand" : "text-ink-muted hover:bg-surface-sunken",
  );
