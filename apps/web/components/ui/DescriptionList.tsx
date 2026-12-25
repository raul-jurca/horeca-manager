import type { ReactNode } from "react";
import { cn } from "./cn";

export type DescriptionItem = {
  /** Stable React key; defaults to the position. */
  key?: string;
  term: ReactNode;
  details: ReactNode;
};

/**
 * Term and details pairs as a real `<dl>` (each pair wrapped in a `<div>`, which HTML allows).
 * `layout="stacked"` puts the term above its details; `"inline"` puts them side by side from `sm` up
 * (term on the left, details on the right, for receipts and summaries).
 */
export function DescriptionList({
  items,
  layout = "stacked",
  dense = false,
  className,
}: {
  items: readonly DescriptionItem[];
  layout?: "stacked" | "inline";
  dense?: boolean;
  className?: string;
}) {
  return (
    <dl className={cn("divide-y divide-line", className)}>
      {items.map((item, i) => (
        <div
          key={item.key ?? i}
          className={cn(
            "flex min-h-11 gap-x-4",
            dense ? "py-1.5" : "py-3",
            layout === "inline"
              ? "flex-col justify-center gap-0.5 sm:flex-row sm:items-center sm:justify-between"
              : "flex-col justify-center gap-0.5",
          )}
        >
          <dt className="text-body-sm text-ink-muted">{item.term}</dt>
          <dd className={cn("text-body text-ink", layout === "inline" && "sm:text-end")}>
            {item.details}
          </dd>
        </div>
      ))}
    </dl>
  );
}
