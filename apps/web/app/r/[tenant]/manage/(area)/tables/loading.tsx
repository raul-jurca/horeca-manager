import { TABLES_COPY } from "@/lib/copy/manage-tables";

export default function Loading() {
  return (
    <div role="status" aria-busy="true" className="space-y-3">
      <span className="sr-only">{TABLES_COPY.loading}</span>
      <div className="h-8 w-40 animate-pulse rounded-lg bg-surface-sunken" />
      <div className="h-14 animate-pulse rounded-card bg-surface-sunken" />
      <div className="h-96 animate-pulse rounded-card bg-surface-sunken" />
    </div>
  );
}
