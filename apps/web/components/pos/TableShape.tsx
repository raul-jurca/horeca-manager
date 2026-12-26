import type { CSSProperties } from "react";
import { AlertIcon, CheckIcon, ClockIcon, ReceiptIcon, UserIcon, cn } from "@/components/ui";
import { reservationsCopy } from "@/lib/copy/reservations";
import { posCopy } from "@/lib/copy/pos";
import { pwaCopy } from "@/lib/copy/pwa";
import { tableDensity, type TableBox } from "@/lib/domain/map-geometry";
import { TABLE_STATE_LABELS, type TableState } from "@/lib/domain/table-state";
import type { PosMapTable } from "@/lib/pos/types";
import { TABLE_STATE_CLASSES } from "./table-view";

const STATE_ICONS: Record<TableState, typeof CheckIcon> = {
  free: CheckIcon,
  seated: UserIcon,
  bill: ReceiptIcon,
  attention: AlertIcon,
};

/**
 * One table or stool on the map, drawn from its data and placed by `box` (canvas pixels).
 *
 * The button is the touch target (`box.hit`, at least 44x44); the shape inside is `box.drawn`,
 * which may be smaller (stools). State is a ring in the `table-*` token PLUS an icon and the
 * state word, so colour is never the only cue. A 2x2 square at 44 px per unit is only 84 px wide:
 * there the icon carries the state visually, the word stays in the text for screen readers, and
 * the guests line shortens to "3 · 12 min" (the word "guests" is also kept for screen readers).
 * Stools show only label and state icon; their other
 * details are in the side panel. `elapsed` is the formatted time since seating.
 */
export function TableShape({
  table,
  box,
  state,
  elapsed,
  reservedAt = null,
  selected,
  onSelect,
}: {
  table: Pick<PosMapTable, "id" | "label" | "seats" | "shape" | "order" | "opening">;
  box: TableBox;
  state: TableState;
  elapsed: string | null;
  /** "20:30" when a booking on this table starts within the booking length (spec 004 AC 11). */
  reservedAt?: string | null;
  selected: boolean;
  onSelect: (tableId: string) => void;
}) {
  const Icon = table.opening ? ClockIcon : STATE_ICONS[state];
  const { order } = table;
  const stool = table.shape === "stool";
  const wide = tableDensity(box.drawn) === "wide";
  const stateWord = table.opening ? pwaCopy.offline.opening : TABLE_STATE_LABELS[state];
  const hitStyle: CSSProperties = {
    left: box.hit.x,
    top: box.hit.y,
    width: box.hit.width,
    height: box.hit.height,
  };
  const drawnStyle: CSSProperties = {
    left: box.drawn.x - box.hit.x,
    top: box.drawn.y - box.hit.y,
    width: box.drawn.width,
    height: box.drawn.height,
  };
  return (
    <button
      type="button"
      aria-pressed={selected}
      data-testid="map-table"
      data-shape={table.shape}
      data-state={state}
      onClick={() => onSelect(table.id)}
      style={hitStyle}
      className="absolute rounded-md text-left text-ink [--focus-gap:var(--hm-canvas)] focus-ring"
    >
      <span
        style={drawnStyle}
        className={cn(
          "absolute flex flex-col overflow-hidden border-2",
          stool
            ? "items-center justify-center rounded-pill"
            : "justify-between rounded-md p-1 text-left",
          TABLE_STATE_CLASSES[state].tile,
          selected && "shadow-selected",
        )}
      >
        {stool ? (
          <>
            <span className="text-label font-semibold leading-4">{table.label}</span>
            <Icon size={12} className="shrink-0" />
            <span className="sr-only">
              {stateWord}, {posCopy.seats(table.seats)}
              {reservedAt ? `, ${reservationsCopy.staff.reservedBadge(reservedAt)}` : ""}
            </span>
          </>
        ) : (
          <>
            <span className="flex items-baseline justify-between gap-1">
              <span className="truncate text-label font-semibold">{table.label}</span>
              <span className="shrink-0 text-body-sm text-ink-muted">
                {posCopy.seats(table.seats)}
              </span>
            </span>
            <span className="flex items-center gap-1 text-label font-medium">
              <Icon size={14} className="shrink-0" />
              <span className={cn("truncate text-body-sm", !wide && "sr-only")}>{stateWord}</span>
            </span>
            {reservedAt ? (
              <span
                data-testid="reserved-badge"
                className="tn flex items-center gap-1 truncate rounded-sm bg-info-soft px-1 text-body-sm font-medium text-info-ink"
              >
                <ClockIcon size={12} className="shrink-0" />
                {wide ? (
                  reservationsCopy.staff.reservedBadge(reservedAt)
                ) : (
                  <>
                    <span aria-hidden="true">{reservedAt}</span>
                    <span className="sr-only">
                      {reservationsCopy.staff.reservedBadge(reservedAt)}
                    </span>
                  </>
                )}
              </span>
            ) : null}
            {order ? (
              <span className="tn truncate text-body-sm text-ink-muted">
                {wide ? (
                  posCopy.guests(order.guest_count)
                ) : (
                  <>
                    {order.guest_count}
                    <span className="sr-only">{` ${posCopy.guestWord(order.guest_count)}`}</span>
                  </>
                )}
                {elapsed ? ` · ${elapsed}` : ""}
              </span>
            ) : null}
          </>
        )}
      </span>
    </button>
  );
}
