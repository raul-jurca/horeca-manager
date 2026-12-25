import { Skeleton } from "./Skeleton";

/**
 * The placeholder of the POS table map: the title row with the area tabs, the map viewport with
 * neutral tiles, and the side panel from `lg` up. The tiles have no status: no colour, icon or
 * word (spec 014 AC 16), because a placeholder must never look like a free or seated table.
 */
export function TableMapSkeleton({ areas = 2, tiles = 12 }: { areas?: number; tiles?: number }) {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Skeleton.Line text="title" width={10} className="mr-2 min-w-16" />
        {areas > 1 ? (
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: areas }, (_, i) => (
              <Skeleton.Block key={i} radius="pill" className="h-11 w-24" />
            ))}
          </div>
        ) : null}
        <Skeleton.Block radius="pill" className="ml-auto h-6 w-20" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section>
          <div
            data-testid="skeleton-map-viewport"
            className="grid h-96 grid-cols-3 content-start gap-6 overflow-hidden rounded-card bg-surface p-6 ring-1 ring-line sm:grid-cols-4 md:grid-cols-6"
          >
            {Array.from({ length: tiles }, (_, i) => (
              <Skeleton.Block key={i} radius="md" className="h-20" />
            ))}
          </div>
        </section>
        <aside className="hidden rounded-card border border-line bg-surface p-4 lg:block">
          <Skeleton.Line width={60} />
        </aside>
      </div>
    </div>
  );
}
