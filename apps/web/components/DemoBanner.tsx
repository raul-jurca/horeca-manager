/** Id of the slot the staff layouts' plan dropdown renders into (`DemoPlanSwitch`, spec 013 AC 15). */
export const DEMO_PLAN_SLOT_ID = "demo-plan-slot";

/**
 * Shown on the demo tenant's public and staff pages only (the tenant layout decides, from `is_demo`).
 * It stays a Server Component with no session read, so public pages stay cacheable; the staff
 * layouts, which know the member, portal the plan dropdown into the slot.
 */
export function DemoBanner() {
  return (
    <div
      role="note"
      className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-warning-soft px-4 py-2 text-center text-body-sm font-medium text-warning-ink"
    >
      <span>Demo restaurant, data resets every night</span>
      <div id={DEMO_PLAN_SLOT_ID} className="contents" />
    </div>
  );
}
