/** Shown on the demo tenant's public and staff pages only (the tenant layout decides, from `is_demo`). */
export function DemoBanner() {
  return (
    <div
      role="note"
      className="bg-warning-soft px-4 py-2 text-center text-body-sm font-medium text-warning-ink"
    >
      Demo restaurant, data resets every night
    </div>
  );
}
