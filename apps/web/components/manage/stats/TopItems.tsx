import { useId } from "react";
import { STATS_COPY } from "@/lib/copy/manage-stats";

/** Top items by quantity sold: a name, the count, and a bar sized against the best seller (the number is the signal). */
export function TopItems({ items }: { items: readonly { name: string; quantity: number }[] }) {
  const headingId = useId();
  const max = Math.max(1, ...items.map((i) => i.quantity));
  return (
    <section aria-labelledby={headingId} className="min-w-0">
      <h3 id={headingId} className="text-body font-semibold text-ink">
        {STATS_COPY.top.title}
      </h3>
      <p className="mb-1 text-body-sm text-ink-muted">{STATS_COPY.top.unit}</p>
      {items.length === 0 ? null : (
        <ol className="divide-y divide-line">
          {items.slice(0, 5).map((item, index) => (
            <li key={`${index}-${item.name}`} className="py-2.5">
              <div className="flex justify-between gap-3">
                <span className="min-w-0 break-words text-body text-ink">{item.name}</span>
                <span className="tn font-mono text-price font-medium text-ink">
                  {item.quantity}
                </span>
              </div>
              <div
                aria-hidden="true"
                className="mt-1.5 h-1.5 rounded-r-sm bg-ink"
                style={{ width: `${Math.round((item.quantity / max) * 100)}%` }}
              />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
