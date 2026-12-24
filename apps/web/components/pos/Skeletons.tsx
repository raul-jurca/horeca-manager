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
