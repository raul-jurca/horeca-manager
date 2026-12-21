import type { DayHours } from "@/lib/domain/opening-status";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/**
 * Weekly opening hours, Monday first. `today` (0 = Monday) marks one row with
 * weight, a "Today" label and `aria-current="date"`. A period that ends after
 * midnight (closes at or before it opens) says "next day". Closed days say "Closed".
 */
export function HoursTable({ days, today }: { days: readonly DayHours[]; today?: number }) {
  return (
    <table className="w-full text-left text-body">
      <caption className="sr-only">Opening hours</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Day</th>
          <th scope="col">Hours</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {days.map((day) => {
          const isToday = day.weekday === today;
          return (
            <tr key={day.weekday} aria-current={isToday ? "date" : undefined}>
              <th
                scope="row"
                className={`min-h-11 py-3 pr-4 align-top ${isToday ? "font-semibold text-ink" : "font-normal text-ink-muted"}`}
              >
                {WEEKDAYS[day.weekday]}
                {isToday ? (
                  <span className="ml-2 rounded-pill bg-brand-soft px-2 py-0.5 text-label font-medium text-brand-ink">
                    Today
                  </span>
                ) : null}
              </th>
              <td
                className={`py-3 align-top font-mono tabular-nums ${isToday ? "font-semibold text-ink" : "text-ink"}`}
              >
                {day.periods.length === 0 ? (
                  <span className="font-sans">Closed</span>
                ) : (
                  <ul>
                    {day.periods.map((p) => (
                      <li key={`${p.opensAt}-${p.closesAt}`}>
                        {p.opensAt} – {p.closesAt}
                        {p.closesAt <= p.opensAt ? (
                          <span className="ml-1 font-sans text-body-sm text-ink-muted">
                            next day
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
