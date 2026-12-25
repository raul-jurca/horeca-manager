import type { ReactNode } from "react";
import { KdsTicketSkeleton, LoadingRegion, Skeleton } from "@/components/ui";

/**
 * The dark panel of the kitchen and bar displays (`data-theme="dark"` is local to it; the rest of /pos
 * stays light). `StationScreen` and the two `loading.tsx` files all use it, so the route's placeholder
 * and its content sit in the same wrapper (spec 014 AC 6).
 */
export function StationPanel({ children }: { children: ReactNode }) {
  return (
    <div
      data-theme="dark"
      className="min-h-[70dvh] rounded-card bg-canvas p-4 text-ink sm:p-6 [--focus-gap:var(--hm-canvas)]"
    >
      {children}
    </div>
  );
}

/** Tickets per column of the placeholder: a busy "New" column, one cooking, one ready. */
const COLUMN_TICKETS = [2, 1, 1] as const;

/**
 * The placeholder of `/pos/kitchen` and `/pos/bar`: the header row (title, summary, controls) and the
 * three ticket columns, each with a heading and `KdsTicketSkeleton`s. No lateness, no status.
 */
export function StationSkeleton() {
  return (
    <StationPanel>
      <LoadingRegion what="tickets" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Skeleton.Line text="title" width={10} className="mr-2 min-w-32" />
          <Skeleton.Line width={20} className="min-w-40" />
          <Skeleton.Block radius="pill" className="ml-auto h-11 w-28" />
        </div>
        <div className="grid items-start gap-4 md:grid-cols-3">
          {COLUMN_TICKETS.map((tickets, column) => (
            <div key={column} className="flex min-w-0 flex-col gap-3">
              <Skeleton.Line text="heading" width={40} className="min-w-20" />
              {Array.from({ length: tickets }, (_, i) => (
                <KdsTicketSkeleton key={i} lines={i === 0 ? 3 : 2} />
              ))}
            </div>
          ))}
        </div>
      </LoadingRegion>
    </StationPanel>
  );
}
