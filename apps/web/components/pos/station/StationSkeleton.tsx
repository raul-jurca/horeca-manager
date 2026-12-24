import type { Station } from "@repo/shared";
import { STATION_COPY } from "@/lib/copy/pos";

/** Loading placeholder for the station displays (`loading.tsx` and the Suspense fallback). */
export function StationSkeleton({ station }: { station: Station }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="flex flex-col gap-4">
      <h1 className="text-display-lg font-semibold text-ink">{STATION_COPY.title[station]}</h1>
      <div aria-hidden="true" className="grid gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <span key={i} className="h-48 animate-pulse rounded-ticket bg-line" />
        ))}
      </div>
      <p className="text-body text-ink-muted">{STATION_COPY.loading}</p>
    </div>
  );
}
