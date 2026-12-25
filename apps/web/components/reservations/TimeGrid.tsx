import { CheckIcon, Skeleton, cn } from "@/components/ui";
import { slotView } from "@/lib/domain/reservations/booking-ui";
import type { AvailabilitySlot } from "@repo/shared";

/** The layout of the time buttons, shared with `TimeGridSkeleton` so the placeholder is the same size. */
const GRID = "grid grid-cols-3 gap-2 sm:grid-cols-4";

/**
 * The times of a day. An unavailable time stays visible, disabled, with its reason as text (never colour
 * alone): dashed border, struck time and the word. The picked time also shows a check mark.
 */
export function TimeGrid({
  slots,
  value,
  onChange,
}: {
  slots: readonly AvailabilitySlot[];
  value: string | null;
  onChange: (startsAt: string) => void;
}) {
  return (
    <ul role="list" className={GRID}>
      {slots.map((slot) => {
        const v = slotView(slot);
        const selected = !v.disabled && v.startsAt === value;
        return (
          <li key={v.startsAt}>
            <button
              type="button"
              disabled={v.disabled}
              aria-pressed={v.disabled ? undefined : selected}
              onClick={() => onChange(v.startsAt)}
              className={cn(
                "focus-ring flex min-h-14 w-full flex-col items-center justify-center rounded-field border px-1 py-1",
                v.disabled
                  ? "cursor-not-allowed border-dashed border-line-strong bg-transparent text-ink-subtle"
                  : selected
                    ? "border-ink bg-ink text-canvas"
                    : "border-line-strong bg-surface text-ink hover:bg-surface-sunken",
              )}
            >
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-medium tabular-nums",
                  v.disabled && "line-through",
                )}
              >
                {selected ? <CheckIcon size={14} /> : null}
                {v.time}
              </span>
              {v.reason ? <span className="text-body-sm">{v.reason}</span> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The placeholder of `TimeGrid` while the times of a day load: the same grid, one 56 px block for each time. A
 * restaurant has about a dozen. It sits in the form, whose "Loading times" status line is the one announcement, so
 * it has no `LoadingRegion`; `skeleton-appear` keeps the 150 ms delay.
 */
export function TimeGridSkeleton({ count = 12 }: { count?: number }) {
  return (
    <ul aria-hidden="true" className={cn(GRID, "skeleton-appear")} data-testid="time-grid-skeleton">
      {Array.from({ length: count }, (_, i) => (
        <li key={i}>
          <Skeleton.Block className="h-14 w-full" />
        </li>
      ))}
    </ul>
  );
}
