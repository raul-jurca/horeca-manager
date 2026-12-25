import { SETTINGS_COPY } from "@/lib/copy/manage-settings";

export default function Loading() {
  return (
    <div role="status" aria-busy="true" className="space-y-3">
      <span className="sr-only">{SETTINGS_COPY.loading}</span>
      <div className="h-8 w-40 animate-pulse rounded-lg bg-surface-sunken" />
      <div className="h-32 animate-pulse rounded-card bg-surface-sunken" />
      <div className="h-32 animate-pulse rounded-card bg-surface-sunken" />
    </div>
  );
}
