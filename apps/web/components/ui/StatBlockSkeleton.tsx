import { Card } from "./Card";
import { Skeleton } from "./Skeleton";

/**
 * The placeholder of one stats block (`DayBlockView`, `RangeBlockView`): six figure cards in the
 * same grid, then the chart panel and the top-items panel in the same two-column layout. The chart
 * has the same height as the real bar chart.
 */
export function StatBlockSkeleton({ figures = 6 }: { figures?: number }) {
  return (
    <div aria-hidden="true" className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {Array.from({ length: figures }, (_, i) => (
          <Card
            key={i}
            variant="ticket"
            className={i === 0 || i === figures - 1 ? "col-span-2 sm:col-span-1" : undefined}
          >
            <Skeleton.Line text="body-sm" width={45} />
            <Skeleton.Line text="heading" width={60} className="mt-0.5 min-h-8" />
          </Card>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card variant="panel" className="min-w-0">
          <Skeleton.Line width={30} />
          <div className="pt-6">
            <Skeleton.Block radius="sm" className="h-44 sm:h-60" />
          </div>
        </Card>
        <Card variant="panel" className="min-w-0">
          <Skeleton.Line width={40} />
          <div className="mt-3 flex flex-col gap-3">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton.Line key={i} width={i % 2 ? 70 : 90} />
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
