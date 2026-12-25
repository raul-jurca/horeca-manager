import { ACTIVITY_COPY } from "@/lib/copy/manage-activity";

export default function ActivityLoading() {
  return (
    <div role="status" aria-busy="true" className="space-y-3">
      <span className="sr-only">{ACTIVITY_COPY.loading}</span>
      <div className="h-10 w-48 animate-pulse rounded-lg bg-surface-sunken" />
      <div className="h-40 animate-pulse rounded-card bg-surface-sunken" />
      <div className="h-16 animate-pulse rounded-card bg-surface-sunken" />
      <div className="h-16 animate-pulse rounded-card bg-surface-sunken" />
      <div className="h-16 animate-pulse rounded-card bg-surface-sunken" />
    </div>
  );
}
