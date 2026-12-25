import { reservationsCopy } from "@/lib/copy/reservations";

/** Loading placeholders for the POS pages (used by `loading.tsx` and the page Suspense fallbacks). */
export function PosMapSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="flex flex-col gap-4">
      <h1 className="text-title font-semibold text-ink">POS</h1>
      <div
        aria-hidden="true"
        className="grid grid-cols-2 gap-3 min-[480px]:grid-cols-3 md:grid-cols-6"
      >
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} className="h-24 animate-pulse rounded-md bg-line" />
        ))}
      </div>
      <p className="text-body text-ink-muted">Loading tables…</p>
    </div>
  );
}

export function OrderSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="flex flex-col gap-4">
      <span aria-hidden="true" className="h-8 w-48 animate-pulse rounded-md bg-line" />
      <div aria-hidden="true" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className="h-20 animate-pulse rounded-md bg-line" />
          ))}
        </div>
        <span className="h-64 animate-pulse rounded-card bg-line" />
      </div>
      <p className="text-body text-ink-muted">Loading order…</p>
    </div>
  );
}

export function BillSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="flex flex-col gap-4">
      <span aria-hidden="true" className="h-8 w-56 animate-pulse rounded-md bg-line" />
      <div aria-hidden="true" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <span className="h-64 animate-pulse rounded-card bg-line" />
        <span className="h-64 animate-pulse rounded-card bg-line" />
      </div>
      <p className="text-body text-ink-muted">Loading bill…</p>
    </div>
  );
}

export function OrdersSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="flex flex-col gap-4">
      <h1 className="text-title font-semibold text-ink">Orders</h1>
      <div aria-hidden="true" className="flex flex-col gap-2">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className="h-16 animate-pulse rounded-md bg-line" />
        ))}
      </div>
      <p className="text-body text-ink-muted">Loading orders…</p>
    </div>
  );
}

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
