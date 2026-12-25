"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { TABLES_COPY as C } from "@/lib/copy/manage-tables";
import { unitSize } from "@/lib/domain/map-geometry";
import {
  DRAG_THRESHOLD_PX,
  dragTarget,
  humanCell,
  isArrowKey,
  type ArrowKey,
  type Cell,
} from "@/lib/domain/table-editor";
import type { TablesEditorArea } from "@/lib/manage/tables";
import { AlertIcon, CheckIcon, UserIcon, cn } from "@/components/ui";
import { sameRef, type EditorItem, type ItemRef } from "./items";

export type Preview = { ref: ItemRef; cell: Cell; problem: "bounds" | "overlap" | null };

/** Neutral tokens only; bars, walls and entrances are scenery, never a state colour. */
const ELEMENT_CLASSES = {
  wall: "border-line-strong bg-line text-ink",
  bar: "border-line-strong bg-surface-sunken text-ink-muted",
  entrance: "border-dashed border-line-strong bg-canvas text-ink-muted",
} as const;

/**
 * The 2D canvas of one area (spec 006 AC 15). Every item is a button: tap or click selects it; press and drag moves it
 * with snapping to whole grid cells (pointer events: mouse, pen and touch, `touch-action: none` on the item so the
 * browser does not pan instead); the arrow keys move the selected item (Shift = larger step). The canvas only reports:
 * `onPreview` while dragging, `onCommit` on release, `onKey` for a key press. Saving, checks and messages are the
 * editor's. The unit is at least 44 px (like the POS map), so a one-cell item is a 44 px touch target and a large area
 * pans.
 */
export function EditorCanvas({
  area,
  items,
  selected,
  preview,
  disabled,
  onSelect,
  onPreview,
  onCommit,
  onKey,
  onKeyFlush,
  onDragActive,
}: {
  area: TablesEditorArea;
  items: EditorItem[];
  selected: ItemRef | null;
  preview: Preview | null;
  disabled: boolean;
  onSelect: (ref: ItemRef) => void;
  onPreview: (ref: ItemRef, cell: Cell | null) => void;
  onCommit: (ref: ItemRef, cell: Cell) => void;
  onKey: (ref: ItemRef, key: ArrowKey, large: boolean) => void;
  onKeyFlush: (ref: ItemRef) => void;
  onDragActive: (active: boolean) => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const drag = useRef<{
    ref: ItemRef;
    pointerId: number;
    sx: number;
    sy: number;
    start: Cell;
    moved: boolean;
    item: EditorItem;
  } | null>(null);

  useLayoutEffect(() => {
    const el = holder.current;
    if (!el) return;
    const measure = () => {
      const w = Math.floor(el.clientWidth);
      if (w > 0) setWidth(w);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [area.id]);

  const grid = useMemo(
    () => ({ width: area.grid_width, height: area.grid_height }),
    [area.grid_width, area.grid_height],
  );
  const unit = unitSize(grid, { width: width - 8, height: 100_000 });

  function cellAt(d: NonNullable<typeof drag.current>, x: number, y: number) {
    return dragTarget({
      start: d.start,
      deltaPx: { x: x - d.sx, y: y - d.sy },
      unit,
      size: d.item,
      grid,
    });
  }

  return (
    <div
      ref={holder}
      data-testid="editor-viewport"
      className="max-h-[70vh] overflow-auto rounded-card bg-surface p-1 ring-1 ring-line"
    >
      <div
        role="group"
        aria-label={C.canvas.label(area.name)}
        aria-describedby="tables-canvas-help"
        data-testid="editor-canvas"
        data-unit={unit}
        style={{
          width: grid.width * unit,
          height: grid.height * unit,
          backgroundImage:
            "linear-gradient(to right, var(--hm-line) 1px, transparent 1px), linear-gradient(to bottom, var(--hm-line) 1px, transparent 1px)",
          backgroundSize: `${unit}px ${unit}px`,
        }}
        className="relative mx-auto border-b border-r border-line"
      >
        {items.map((item) => {
          const isSelected = sameRef(selected, item.ref);
          const live = preview && sameRef(preview.ref, item.ref) ? preview : null;
          const cell = live?.cell ?? { x: item.x, y: item.y };
          const blocked = live?.problem != null;
          const isTable = item.table !== null;
          const stool = item.table?.shape === "stool";
          const at = humanCell({ x: item.x, y: item.y });
          return (
            <button
              key={`${item.ref.type}-${item.ref.id}`}
              type="button"
              aria-pressed={isSelected}
              aria-label={`${item.name}, ${C.canvas.at(at.column, at.row)}`}
              data-item-id={item.ref.id}
              data-testid={isTable ? "editor-table" : "editor-element"}
              data-kind={item.element?.kind}
              style={{
                left: cell.x * unit,
                top: cell.y * unit,
                width: item.width * unit,
                height: item.height * unit,
              }}
              onClick={() => onSelect(item.ref)}
              onPointerDown={(e) => {
                if (disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
                onSelect(item.ref);
                e.currentTarget.setPointerCapture?.(e.pointerId);
                drag.current = {
                  ref: item.ref,
                  pointerId: e.pointerId,
                  sx: e.clientX,
                  sy: e.clientY,
                  start: { x: item.x, y: item.y },
                  moved: false,
                  item,
                };
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d || d.pointerId !== e.pointerId || !sameRef(d.ref, item.ref)) return;
                if (!d.moved) {
                  if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < DRAG_THRESHOLD_PX) return;
                  d.moved = true;
                  onDragActive(true);
                }
                onPreview(d.ref, cellAt(d, e.clientX, e.clientY));
              }}
              onPointerUp={(e) => {
                const d = drag.current;
                if (!d || d.pointerId !== e.pointerId || !sameRef(d.ref, item.ref)) return;
                drag.current = null;
                if (!d.moved) return;
                // the editor settles the drop (and any held refresh) when its save ends
                onCommit(d.ref, cellAt(d, e.clientX, e.clientY));
              }}
              onPointerCancel={() => {
                const d = drag.current;
                drag.current = null;
                if (d?.moved) {
                  onDragActive(false);
                  onPreview(d.ref, null);
                }
              }}
              onKeyDown={(e) => {
                if (!isArrowKey(e.key) || disabled) return;
                e.preventDefault();
                onKey(item.ref, e.key, e.shiftKey);
              }}
              onBlur={() => onKeyFlush(item.ref)}
              className={cn(
                "absolute box-border flex touch-none select-none flex-col overflow-hidden border-2 p-1 text-left text-ink focus-ring [--focus-gap:var(--hm-canvas)]",
                stool ? "items-center justify-center rounded-pill" : "justify-between rounded-md",
                isTable
                  ? "border-line-strong bg-surface"
                  : cn("rounded-sm", ELEMENT_CLASSES[item.element!.kind]),
                isSelected && "z-10 border-brand shadow-selected",
                blocked && "z-20 border-danger bg-danger-soft",
                !disabled && "cursor-grab active:cursor-grabbing",
                live && "opacity-90",
              )}
            >
              <span className="flex items-start justify-between gap-1">
                <span className="truncate text-label font-semibold">{item.title}</span>
                {isSelected ? (
                  <CheckIcon size={14} aria-hidden="true" className="shrink-0 text-brand-ink" />
                ) : null}
              </span>
              {item.table && !stool ? (
                <span className="tn flex items-center gap-1 text-body-sm text-ink-muted">
                  <UserIcon size={14} aria-hidden="true" />
                  {item.table.seats}
                </span>
              ) : null}
              {blocked ? (
                <span className="flex items-center gap-1 text-label font-medium text-danger-ink">
                  <AlertIcon size={14} aria-hidden="true" />
                  {stool || item.width < 2 ? null : <span>{C.canvas.blockedShort}</span>}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
