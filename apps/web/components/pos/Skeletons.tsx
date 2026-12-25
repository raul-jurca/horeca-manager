import { reservationsCopy } from "@/lib/copy/reservations";

/** Loading placeholders for the POS pages (used by `loading.tsx` and the page Suspense fallbacks). */
export function ReservationsSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="flex flex-col gap-4">
      <h1 className="text-title font-semibold text-ink">{reservationsCopy.staff.title}</h1>
      <div aria-hidden="true" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="h-16 animate-pulse rounded-card bg-line" />
          ))}
        </div>
        <span className="hidden h-64 animate-pulse rounded-card bg-line lg:block" />
      </div>
      <p className="text-body text-ink-muted">{reservationsCopy.staff.loading}</p>
    </div>
  );
}

export function QueueSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="flex flex-col gap-4">
      <h1 className="text-title font-semibold text-ink">Queue</h1>
      <div aria-hidden="true" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex flex-col gap-2.5">
          {Array.from({ length: 5 }, (_, i) => (
            <span key={i} className="h-20 animate-pulse rounded-card bg-line" />
          ))}
        </div>
        <span className="h-96 animate-pulse rounded-card bg-line" />
      </div>
      <p className="text-body text-ink-muted">Loading the queue…</p>
    </div>
  );
}
