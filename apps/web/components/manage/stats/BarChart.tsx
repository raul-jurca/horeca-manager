import { barPercent } from "@/lib/domain/stats/display";
import { cn } from "@/components/ui";

export type BarItem = {
  id: string;
  /** Axis text under the bar; null leaves a gap (a long axis shows only some). */
  tick: string | null;
  /** The row label of the table alternative ("13:00–14:00", "Fri 18 Dec"). */
  label: string;
  value: number;
  /** The amount in full, for the table ("1.890,00 lei"). */
  valueText: string;
  /** The short amount printed above a bar ("1.890"). */
  barText: string;
  /** The table's third column ("3 closed bills"); "In progress" goes here as text for the hour in progress. */
  detail: string;
  inProgress?: boolean;
};

/**
 * A presentational bar chart with a table alternative (spec 006 AC 30; design screens 12 and M14). No chart library: the
 * bars are `aria-hidden` boxes sized in percent, and the `role="img"` wrapper's name sums the chart up. A screen reader
 * also gets a real `<table>` of every bar. The hour in progress is drawn with a dashed outline and is named by text in
 * the table and in `inProgressNote`, never by colour alone.
 */
export function BarChart({
  title,
  caption,
  items,
  summary,
  columns,
  inProgressNote,
  inProgressText,
  barLabelEvery = 0,
}: {
  title: string;
  caption: string;
  items: readonly BarItem[];
  /** The accessible name of the graphic. */
  summary: string;
  columns: { label: string; value: string; detail: string };
  inProgressNote?: string;
  /** Text under the axis of the bar in progress ("In progress"). */
  inProgressText?: string;
  /** Also print the value above every Nth bar (1 = all). The peak and the bar in progress always have one. */
  barLabelEvery?: number;
}) {
  const max = Math.max(0, ...items.map((i) => i.value));
  const peak = items.find((i) => i.value === max && max > 0);
  return (
    <figure className="min-w-0">
      <figcaption className="mb-3 text-body-sm text-ink-muted">{caption}</figcaption>
      <div role="img" aria-label={summary} className="pt-6">
        <div className="flex h-44 items-end border-b border-line-strong sm:h-60" aria-hidden="true">
          {items.map((item, index) => {
            const labelled =
              item === peak ||
              item.inProgress ||
              (barLabelEvery > 0 && index % barLabelEvery === 0);
            return (
              <div
                key={item.id}
                className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
              >
                {labelled && item.value > 0 ? (
                  <span className="tn text-body-sm font-medium whitespace-nowrap text-ink">
                    {item.barText}
                  </span>
                ) : null}
                <div
                  className={cn(
                    "w-full max-w-7 rounded-t-sm",
                    item.inProgress
                      ? "min-h-2 border-2 border-dashed border-ink bg-surface-sunken"
                      : "bg-ink",
                  )}
                  style={{ height: `${barPercent(item.value, max)}%` }}
                />
              </div>
            );
          })}
        </div>
        <div className="mt-1.5 flex" aria-hidden="true">
          {items.map((item) => (
            <span
              key={item.id}
              className="tn min-w-0 flex-1 text-center text-body-sm whitespace-nowrap text-ink-muted"
            >
              {item.tick}
            </span>
          ))}
        </div>
        {inProgressText && items.some((i) => i.inProgress) ? (
          <div className="flex" aria-hidden="true">
            {items.map((item) => (
              <span
                key={item.id}
                className="min-w-0 flex-1 text-center text-body-sm font-medium whitespace-nowrap text-ink"
              >
                {item.inProgress ? inProgressText : null}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      {inProgressNote && items.some((i) => i.inProgress) ? (
        <p className="mt-2 text-body-sm text-ink-muted">{inProgressNote}</p>
      ) : null}
      {/* The wrapper is the `sr-only` box (1 px, clipped). A table cannot shrink to 1 px, so on its own it
          would be `position: absolute` with no positioned ancestor and widen the page (#239, as #229).
          Never put `sr-only` on the `<table>` itself. */}
      <div className="sr-only">
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">{columns.label}</th>
              <th scope="col">{columns.value}</th>
              <th scope="col">{columns.detail}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <th scope="row">{item.label}</th>
                <td>{item.valueText}</td>
                <td>{item.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
