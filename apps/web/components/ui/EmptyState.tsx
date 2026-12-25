import type { ReactNode } from "react";
import { cn } from "./cn";

/** A "nothing here yet" panel: what is empty, why, and what to do about it. */
export function EmptyState({
  icon,
  title,
  text,
  action,
  as: Heading = "h2",
  className,
}: {
  /** Decorative icon (pass an icon from `ui/icons`); the title carries the meaning. */
  icon?: ReactNode;
  title: string;
  text?: ReactNode;
  action?: ReactNode;
  /** Heading level to fit the page outline. */
  as?: "h2" | "h3" | "h4" | "p";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-3 rounded-card border border-dashed border-line-strong bg-surface px-6 py-10 text-center",
        className,
      )}
    >
      {icon ? (
        <span aria-hidden="true" className="text-ink-subtle">
          {icon}
        </span>
      ) : null}
      <Heading className="text-heading font-semibold text-ink">{title}</Heading>
      {text ? <div className="max-w-prose text-body text-ink-muted">{text}</div> : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}
