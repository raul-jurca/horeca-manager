import { DescriptionList, type DescriptionItem } from "@/components/ui";
import type { DayHours } from "@/lib/domain/opening-status";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/**
 * Weekly opening hours, Monday first, as a description list: the day is the term and its periods the details, so
 * a phone shows one day per block with no sideways scroll and no extra tab stop, and wider screens put the hours
 * beside the day. `today` (0 = Monday) marks one day with weight, a "Today" label and `aria-current="date"`. A
 * period that ends after midnight (closes at or before it opens) says "next day". Closed days say "Closed".
 */
export function HoursList({ days, today }: { days: readonly DayHours[]; today?: number }) {
  const items: DescriptionItem[] = days.map((day) => {
    const isToday = day.weekday === today;
    return {
      key: String(day.weekday),
      term: (
        <span
          aria-current={isToday ? "date" : undefined}
          className={isToday ? "font-semibold text-ink" : undefined}
        >
          {WEEKDAYS[day.weekday]}
          {isToday ? (
            <span className="ml-2 rounded-pill bg-brand-soft px-2 py-0.5 text-label font-medium text-brand-ink">
              Today
            </span>
          ) : null}
        </span>
      ),
      details:
        day.periods.length === 0 ? (
          <span className={isToday ? "font-semibold" : undefined}>Closed</span>
        ) : (
          <ul className={isToday ? "font-semibold" : undefined}>
            {day.periods.map((p) => (
              <li key={`${p.opensAt}-${p.closesAt}`} className="font-mono tabular-nums">
                {p.opensAt} – {p.closesAt}
                {p.closesAt <= p.opensAt ? (
                  <span className="ml-1 font-sans text-body-sm font-normal text-ink-muted">
                    next day
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ),
    };
  });
  return <DescriptionList items={items} layout="inline" dense />;
}
