import type { CSSProperties } from "react";
import { cn } from "./cn";

/** Text styles a `Skeleton.Line` can reserve the height of (design README type scale). */
export type SkeletonText = "body" | "body-sm" | "label" | "heading" | "title" | "ticket";

const textClass: Record<SkeletonText, string> = {
  body: "text-body",
  "body-sm": "text-body-sm",
  label: "text-label",
  heading: "text-heading",
  title: "text-title",
  ticket: "text-ticket",
};

export type SkeletonRadius = "sm" | "md" | "lg" | "ticket" | "card" | "pill";

const radiusClass: Record<SkeletonRadius, string> = {
  sm: "rounded-sm",
  md: "rounded-md",
  lg: "rounded-lg",
  ticket: "rounded-ticket",
  card: "rounded-card",
  pill: "rounded-pill",
};

/** Every shape pulses and is hidden from assistive technology; `LoadingRegion` announces once. */
const shape = "skeleton-pulse bg-skeleton";

/**
 * A line of text. It reserves the full line height of `text` and draws a bar inside it, so a
 * page of lines is as tall as the page of real text that replaces it. `width` is a percentage.
 */
function Line({
  width = 100,
  text = "body",
  className,
}: {
  width?: number;
  text?: SkeletonText;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-testid="skeleton-line"
      style={{ width: `${width}%` }}
      className={cn("flex min-h-[1lh] max-w-full items-center", textClass[text], className)}
    >
      <span className={cn(shape, "block h-[0.75em] w-full rounded-sm")} />
    </span>
  );
}

/** Any box. Give it a size with `className` (`h-24`, `w-full`) and a radius token. */
function Block({ radius = "md", className }: { radius?: SkeletonRadius; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-testid="skeleton-block"
      className={cn(shape, "block", radiusClass[radius], className)}
    />
  );
}

/** A round shape (avatar, round table, icon); `size` is in px. */
function Circle({ size = 40, className }: { size?: number; className?: string }) {
  const style: CSSProperties = { width: size, height: size };
  return (
    <span
      aria-hidden="true"
      data-testid="skeleton-circle"
      style={style}
      className={cn(shape, "block shrink-0 rounded-pill", className)}
    />
  );
}

export const Skeleton = { Line, Block, Circle };
