import { Skeleton } from "./Skeleton";

/**
 * The placeholder of a list of records, in the two shapes the app uses:
 *  - `divided`: rows in one bordered list, like the activity log (time, person, action, table or order);
 *  - `cards`: one card per row, like the staff list (name and badges, email, last active, controls).
 */
export function ListRowsSkeleton({
  rows = 5,
  variant = "divided",
}: {
  rows?: number;
  variant?: "divided" | "cards";
}) {
  if (variant === "cards") {
    return (
      <ul aria-hidden="true" className="space-y-3">
        {Array.from({ length: rows }, (_, i) => (
          <li
            key={i}
            className="space-y-3 rounded-card border border-line bg-surface px-4 py-4 sm:px-5"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Skeleton.Line text="heading" width={35} />
              <Skeleton.Block radius="pill" className="h-6 w-16" />
            </div>
            <Skeleton.Line text="body-sm" width={50} />
            <Skeleton.Line text="body-sm" width={30} />
            <div className="flex flex-wrap gap-2">
              <Skeleton.Block className="h-11 w-24" />
              <Skeleton.Block className="h-11 w-24" />
            </div>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ol
      aria-hidden="true"
      className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface"
    >
      {Array.from({ length: rows }, (_, i) => (
        <li
          key={i}
          className="grid gap-x-4 gap-y-1 px-4 py-3 md:grid-cols-[4rem_12rem_1fr_auto] md:items-start"
        >
          <Skeleton.Line text="body-sm" width={70} />
          <Skeleton.Line width={80} />
          <div className="min-w-0">
            <Skeleton.Line width={90} />
            <Skeleton.Line text="body-sm" width={50} />
          </div>
          <Skeleton.Line text="body-sm" width={50} />
        </li>
      ))}
    </ol>
  );
}
