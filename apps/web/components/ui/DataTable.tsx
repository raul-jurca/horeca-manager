import type { ReactNode } from "react";
import { cn } from "./cn";

export type DataTableBreakpoint = "sm" | "md" | "lg";

export type DataTableColumn<Row> = {
  /** Stable id of the column (React key). */
  key: string;
  header: ReactNode;
  cell: (row: Row, index: number) => ReactNode;
  /** Text alignment; use `end` for numbers and prices. Default `start`. */
  align?: "start" | "center" | "end";
  /** Any CSS width (`"8rem"`, `"20%"`). Without it the column sizes to its content. */
  width?: string;
  /** Hide the column below this breakpoint (it shows from the breakpoint up). */
  hideBelow?: DataTableBreakpoint;
  /** Keep the header for screen readers but do not show it (an actions column). */
  headerHidden?: boolean;
};

/** The parts of a column that decide the layout; a skeleton for the table only needs these. */
export type DataTableColumnLayout = Pick<
  DataTableColumn<never>,
  "key" | "header" | "align" | "width" | "hideBelow" | "headerHidden"
>;

const align = { start: "text-start", center: "text-center", end: "text-end" } as const;
const hideBelow: Record<DataTableBreakpoint, string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
};

/** Class of one cell, shared by header and body cells so a skeleton can reuse it. */
export function dataTableCellClass(
  col: Pick<DataTableColumnLayout, "align" | "hideBelow">,
  dense: boolean,
): string {
  return cn(
    "px-4 align-middle",
    dense ? "py-2" : "py-3",
    align[col.align ?? "start"],
    col.hideBelow && hideBelow[col.hideBelow],
  );
}

export type DataTableProps<Row> = {
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  getRowKey: (row: Row, index: number) => string;
  /** A `data-testid` for each body row, for tests that find a record by its row. */
  getRowTestId?: (row: Row, index: number) => string;
  /** Names the table. Required for screen readers; with `captionHidden` it is not shown. */
  caption: string;
  captionHidden?: boolean;
  /** Rendered instead of the table when `rows` is empty (usually an `EmptyState`). */
  empty?: ReactNode;
  /** Tighter rows for read-only data. Controls inside cells must still be 44px high. */
  dense?: boolean;
  className?: string;
};

/**
 * A real `<table>` for lists of records.
 *
 * Mobile: the table scrolls horizontally inside its own region and the first column is sticky, so a row
 * keeps its name in view while the rest scrolls. Cards were rejected: they drop table semantics and make
 * the loading skeleton differ from the table. Use `hideBelow` to drop secondary columns on a phone.
 * The first column is the row header (`<th scope="row">`), so never set `hideBelow` on it.
 * The scroll region is focusable, so a keyboard user can scroll it. It is `relative` on purpose: the
 * `sr-only` text of a hidden header is `position: absolute`, and without a positioned scroll region its
 * containing block is outside it, so overflow does not clip it and it widens the page (#229).
 */
export function DataTable<Row>({
  columns,
  rows,
  getRowKey,
  getRowTestId,
  caption,
  captionHidden = false,
  empty,
  dense = false,
  className,
}: DataTableProps<Row>) {
  if (rows.length === 0 && empty !== undefined) return <>{empty}</>;
  return (
    <div
      role="region"
      aria-label={caption}
      tabIndex={0}
      className={cn(
        "focus-ring relative overflow-x-auto rounded-card border border-line bg-surface [--focus-gap:var(--hm-surface)]",
        className,
      )}
    >
      <table className="w-full border-collapse text-body text-ink">
        <caption
          className={
            captionHidden ? "sr-only" : "px-4 py-3 text-start text-heading font-semibold text-ink"
          }
        >
          {caption}
        </caption>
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
                {col.headerHidden ? <span className="sr-only">{col.header}</span> : col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr
              key={getRowKey(row, r)}
              data-testid={getRowTestId?.(row, r)}
              className="border-b border-line last:border-b-0"
            >
              {columns.map((col, i) =>
                i === 0 ? (
                  <th
                    key={col.key}
                    scope="row"
                    className={cn(
                      dataTableCellClass(col, dense),
                      "sticky left-0 z-10 bg-surface font-medium",
                    )}
                  >
                    {col.cell(row, r)}
                  </th>
                ) : (
                  <td key={col.key} className={dataTableCellClass(col, dense)}>
                    {col.cell(row, r)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
