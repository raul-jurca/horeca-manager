import type { DayChip } from "@/lib/domain/reservations/booking-ui";
import { reservationsCopy } from "@/lib/copy/reservations";
import { CheckIcon, cn } from "@/components/ui";

/** Day chips across the booking window. A row that scrolls sideways on a phone; each chip is 44 px or more. */
export function DayPicker({
  days,
  value,
  onChange,
}: {
  days: readonly DayChip[];
  value: string;
  onChange: (day: string) => void;
}) {
  return (
    <div
      role="group"
      aria-labelledby="day-label"
      className="-mx-5 flex snap-x scroll-px-5 gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
    >
      {days.map((d) => {
        const selected = d.day === value;
        return (
          <button
            key={d.day}
            type="button"
            aria-pressed={selected}
            aria-label={d.isToday ? `${reservationsCopy.book.today}, ${d.long}` : d.long}
            onClick={() => onChange(d.day)}
            className={cn(
              "focus-ring flex min-h-16 min-w-16 shrink-0 snap-start flex-col items-center justify-center rounded-lg border px-2",
              selected
                ? "border-ink bg-ink text-canvas"
                : "border-line-strong bg-surface text-ink hover:bg-surface-sunken",
            )}
          >
            {selected ? <CheckIcon size={12} /> : null}
            <span className="text-label">
              {d.isToday ? reservationsCopy.book.today : d.weekday}
            </span>
            <span className="text-heading font-semibold tabular-nums">{d.dayOfMonth}</span>
          </button>
        );
      })}
    </div>
  );
}
