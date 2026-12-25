"use client";

import { useRef, useState } from "react";
import { MENU_COPY as C } from "@/lib/copy/manage-settings";
import { dropIndexAt } from "@/lib/domain/menu-admin";
import type { MenuAdminCategory } from "@/lib/manage/menu";
import { CheckIcon, GripIcon, cn } from "@/components/ui";

const CHIP = "inline-flex min-h-11 items-center rounded-pill border text-body font-medium";
const chipTone = (active: boolean) =>
  active
    ? "border-brand bg-brand-soft text-brand-ink"
    : "border-line-strong bg-surface text-ink hover:bg-surface-sunken";

/**
 * The category tabs (spec 006 AC 9, 12): "All", then one tab per category. Each category tab has a grip: press it
 * and drag (mouse, pen or touch, through pointer events) to another tab; ONE move is made on drop, with the final
 * index. The grip is for pointers only; the keyboard uses the up and down buttons of the selected category.
 */
export function CategoryTabs({
  categories,
  selectedId,
  total,
  disabled,
  onSelect,
  onMove,
}: {
  categories: MenuAdminCategory[];
  selectedId: string | null;
  total: number;
  disabled: boolean;
  onSelect: (id: string | null) => void;
  onMove: (category: MenuAdminCategory, toIndex: number) => void;
}) {
  const boxes = useRef<(HTMLElement | null)[]>([]);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);

  function over(clientX: number, clientY: number, from: number) {
    const rects = boxes.current
      .slice(0, categories.length)
      .map((el) => el!.getBoundingClientRect());
    return dropIndexAt(rects, clientX, clientY, from);
  }

  return (
    <div>
      <div role="group" aria-label={C.categories.filter} className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={selectedId === null}
          onClick={() => onSelect(null)}
          className={cn(CHIP, "focus-ring gap-1.5 px-4", chipTone(selectedId === null))}
        >
          {selectedId === null ? <CheckIcon size={16} aria-hidden="true" /> : null}
          {C.categories.all} <span className="tabular-nums">{total}</span>
        </button>
        {categories.map((c, i) => {
          const active = c.id === selectedId;
          const target = drag !== null && drag.over === i && drag.from !== i;
          return (
            <div
              key={c.id}
              ref={(el) => {
                boxes.current[i] = el;
              }}
              className={cn(
                CHIP,
                chipTone(active),
                drag?.from === i && "border-dashed opacity-60",
                target && "ring-2 ring-brand",
              )}
            >
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(c.id)}
                className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-pill pl-4 pr-2"
              >
                {active ? <CheckIcon size={16} aria-hidden="true" /> : null}
                {c.name} <span className="tabular-nums">{c.item_count}</span>
              </button>
              <span
                aria-hidden="true"
                title={C.categories.drag(c.name)}
                data-drag-handle={c.id}
                onPointerDown={(e) => {
                  if (disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDrag({ from: i, over: i });
                }}
                onPointerMove={(e) => {
                  if (drag?.from === i) setDrag({ from: i, over: over(e.clientX, e.clientY, i) });
                }}
                onPointerUp={(e) => {
                  if (drag?.from !== i) return;
                  const to = over(e.clientX, e.clientY, i);
                  setDrag(null);
                  if (to !== i) onMove(c, to);
                }}
                onPointerCancel={() => setDrag(null)}
                className={cn(
                  "inline-flex size-11 touch-none select-none items-center justify-center rounded-pill text-ink-muted",
                  disabled ? "opacity-50" : "cursor-grab active:cursor-grabbing",
                )}
              >
                <GripIcon size={18} />
              </span>
            </div>
          );
        })}
      </div>
      {drag ? (
        <p className="mt-2 text-body-sm text-ink-muted">
          {C.categories.dragging(categories[drag.from]!.name, drag.over + 1, categories.length)}
        </p>
      ) : null}
    </div>
  );
}
