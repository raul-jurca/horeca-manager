import { dataTableCellClass, type DataTableColumnLayout } from "./DataTable";
import { Skeleton } from "./Skeleton";
import { cn } from "./cn";

/**
 * The placeholder of a `DataTable`: the same columns (width, alignment, `hideBelow`), the same cell
 * classes through `dataTableCellClass`, and `rows` body rows. Headers show their real text; the
 * cells are lines. The whole table is `aria-hidden`.
 *
 * `showHeader={false}` draws body rows only, for the rows that "Load more" adds below a list.
 */
export function DataTableSkeleton({
  columns,
  rows = 5,
  dense = false,
  showHeader = true,
  className,
}: {
  columns: readonly DataTableColumnLayout[];
  rows?: number;
  dense?: boolean;
  showHeader?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "overflow-hidden rounded-card border border-line bg-surface [--focus-gap:var(--hm-surface)]",
        className,
      )}
    >
      <table className="w-full border-collapse text-body text-ink">
        {showHeader ? (
          <thead>
            <tr className="border-b border-line-strong bg-surface-sunken">
              {columns.map((col, i) => (
                <th
                  key={col.key}
                  scope="col"
                  style={col.width ? { width: col.width } : undefined}
                  className={cn(
                    dataTableCellClass(col, dense),
                    "text-label font-medium whitespace-nowrap text-ink-muted",
                    i === 0 && "sticky left-0 z-10 bg-surface-sunken",
                  )}
                >
                  {col.headerHidden ? null : col.header}
                </th>
              ))}
            </tr>
          </thead>
        ) : null}
        <tbody>
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r} className="border-b border-line last:border-b-0">
              {columns.map((col, i) => {
                const Cell = i === 0 ? "th" : "td";
                return (
                  <Cell
                    key={col.key}
                    className={cn(
                      dataTableCellClass(col, dense),
                      i === 0 && "sticky left-0 z-10 bg-surface font-medium",
                    )}
                  >
                    <Skeleton.Line
                      width={col.align === "end" ? 50 : 70}
                      className={col.align === "end" ? "ms-auto" : undefined}
                    />
                  </Cell>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
