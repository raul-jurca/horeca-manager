import { Skeleton } from "./Skeleton";

/**
 * The placeholder of a kitchen or bar ticket (`TicketCard`): the same card, header (table and
 * byline, minutes), `lines` item rows and the action buttons row. No late border, no status.
 */
export function KdsTicketSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <article
      aria-hidden="true"
      className="flex flex-col gap-3 rounded-ticket border-2 border-line bg-surface p-4 [--focus-gap:var(--hm-surface)]"
    >
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <Skeleton.Line text="ticket" width={40} />
          <Skeleton.Line text="body-sm" width={60} />
        </div>
        <div className="flex flex-col items-end gap-1">
          <Skeleton.Block radius="pill" className="h-6 w-16" />
        </div>
      </header>
      <ul className="flex flex-col divide-y divide-line border-t border-line">
        {Array.from({ length: lines }, (_, i) => (
          <li key={i} className="flex items-start gap-3 py-2">
            <span className="w-8 shrink-0">
              <Skeleton.Line text="heading" width={60} />
            </span>
            <div className="min-w-0 flex-1">
              <Skeleton.Line text="heading" width={i % 2 ? 55 : 75} />
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Skeleton.Block className="h-11 w-28" />
      </div>
    </article>
  );
}
