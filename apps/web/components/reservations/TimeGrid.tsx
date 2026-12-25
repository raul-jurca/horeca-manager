import { CheckIcon, cn } from "@/components/ui";
import { slotView } from "@/lib/domain/reservations/booking-ui";
import type { AvailabilitySlot } from "@repo/shared";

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
    <ul role="list" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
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
