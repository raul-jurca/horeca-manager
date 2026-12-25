import { STAFF_COPY } from "@/lib/copy/manage-staff";

export default function StaffLoading() {
  return (
    <div role="status" aria-busy="true" className="space-y-3">
      <span className="sr-only">{STAFF_COPY.loading}</span>
      <div className="h-8 w-40 animate-pulse rounded-lg bg-surface-sunken" />
      <div className="h-24 animate-pulse rounded-card bg-surface-sunken" />
      <div className="h-24 animate-pulse rounded-card bg-surface-sunken" />
    </div>
  );
}
