import type { ElementType, HTMLAttributes } from "react";
import { cn } from "./cn";

export type CardProps = HTMLAttributes<HTMLElement> & {
  /** Element to render; use `section`/`article` for landmarks or list items. */
  as?: ElementType;
  /** `panel` = 24px radius (order panel), `ticket` = 20px (KDS), `inset` = 16px on canvas. */
  variant?: "panel" | "ticket" | "inset";
};

const variants = {
  panel: "rounded-card border border-line bg-surface px-6 py-5",
  ticket: "rounded-ticket border border-line bg-surface px-4 py-3.5",
  inset: "rounded-lg bg-canvas p-4",
};

export function Card({ as: Tag = "div", variant = "panel", className, ...rest }: CardProps) {
  return <Tag className={cn(variants[variant], className)} {...rest} />;
}
