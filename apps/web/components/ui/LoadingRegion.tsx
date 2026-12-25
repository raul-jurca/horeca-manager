import type { ReactNode } from "react";
import { cn } from "./cn";
import { LoadingStatus } from "./LoadingStatus";

/**
 * The wrapper of every loading placeholder (spec 014 AC 14, 17, 19). It is a server component, so a
 * `loading.tsx` can use it directly:
 *
 * ```tsx
 * export default function Loading() {
 *   return (
 *     <LoadingRegion what="orders">
 *       <DataTableSkeleton columns={columns} />
 *     </LoadingRegion>
 *   );
 * }
 * ```
 *
 * It sets `aria-busy="true"`, renders one visually hidden `role="status"` label ("Loading orders…")
 * and puts the skeleton inside a wrapper that fades in after the `skeleton-delay` token. After 10 s
 * the label turns into "Still loading…" and a "Try again" button appears (see `LoadingStatus`).
 * When the real content replaces the region, `aria-busy` goes with it.
 *
 * `className` lays out the skeleton (`space-y-4`, a grid); the outer element stays a plain block.
 */
export function LoadingRegion({
  what,
  children,
  className,
}: {
  /** What is loading, lower case, e.g. "orders", "the menu". Becomes "Loading <what>…". */
  what: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div aria-busy="true" data-testid="loading-region">
      <LoadingStatus what={what} />
      <div data-testid="skeleton" className={cn("skeleton-appear", className)}>
        {children}
      </div>
    </div>
  );
}
