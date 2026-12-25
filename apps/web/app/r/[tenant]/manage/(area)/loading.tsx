import { STATS_COPY } from "@/lib/copy/manage-stats";

export default function Loading() {
  return (
    <div role="status" aria-busy="true" className="space-y-3">
      <span className="sr-only">{STATS_COPY.loading}</span>
      <div className="h-10 w-48 animate-pulse rounded-lg bg-surface-sunken" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-ticket bg-surface-sunken" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-card bg-surface-sunken" />
    </div>
  );
}
