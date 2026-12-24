import type { CSSProperties } from "react";
import { AlertIcon, CheckIcon, ReceiptIcon, UserIcon, cn } from "@/components/ui";
import { TABLE_STATE_LABELS, type TableState } from "@/lib/domain/table-state";
import type { PosMapTable } from "@/lib/pos/types";
import { TABLE_STATE_CLASSES, pluralize } from "./table-view";

const STATE_ICONS: Record<TableState, typeof CheckIcon> = {
  free: CheckIcon,
  seated: UserIcon,
  bill: ReceiptIcon,
  attention: AlertIcon,
};

/**
 * One table on the map. A button: tapping selects the table (the side panel or sheet shows its
 * summary). State is the text label plus an icon; the outline colour is a third, redundant cue.
 * `elapsed` is the formatted time since seating (null until the clock is known).
 */
export function TableTile({
  table,
  state,
  elapsed,
  selected,
  onSelect,
  className,
  style,
}: {
  table: Pick<PosMapTable, "id" | "label" | "seats" | "order">;
  state: TableState;
  elapsed: string | null;
  selected: boolean;
  onSelect: (tableId: string) => void;
  className?: string;
  style?: CSSProperties;
}) {
  const Icon = STATE_ICONS[state];
  const { order } = table;
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(table.id)}
      style={style}
      className={cn(
        "flex min-h-11 min-w-11 flex-col justify-between gap-1 overflow-hidden rounded-md border-2 p-2 text-left text-ink",
        "[--focus-gap:var(--hm-surface)] focus-ring",
        TABLE_STATE_CLASSES[state].tile,
        selected && "shadow-selected",
        className,
      )}
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="truncate text-heading font-semibold">{table.label}</span>
        <span className="shrink-0 text-body-sm text-ink-muted">
          {pluralize(table.seats, "seat")}
        </span>
      </span>
      <span className="flex items-center gap-1.5 text-label font-medium">
        <Icon size={14} className="shrink-0" />
        <span>{TABLE_STATE_LABELS[state]}</span>
      </span>
      {order ? (
        <span className="tn truncate text-body-sm text-ink-muted">
          {pluralize(order.guest_count, "guest")}
          {elapsed ? ` · ${elapsed}` : ""}
        </span>
      ) : null}
    </button>
  );
}
