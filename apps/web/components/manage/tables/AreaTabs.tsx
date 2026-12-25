"use client";

import { useRef, useState } from "react";
import type { Area } from "@repo/shared";
import { TABLES_COPY as C } from "@/lib/copy/manage-tables";
import { dropIndexAt } from "@/lib/domain/menu-admin";
import { CheckIcon, GripIcon, cn } from "@/components/ui";

const CHIP = "inline-flex min-h-11 items-center rounded-pill border text-body font-medium";
const chipTone = (active: boolean) =>
  active
    ? "border-brand bg-brand-soft text-brand-ink"
    : "border-line-strong bg-surface text-ink hover:bg-surface-sunken";

type TabArea = Pick<Area, "id" | "name"> & { count: number };

/**
 * The area tabs (spec 006 AC 14): one tab per area with its table count. Each tab has a grip: press it and drag (mouse,
 * pen or touch, through pointer events) to another tab; ONE move is made on drop, with the final index. The grip is for
 * pointers; the keyboard uses the earlier and later buttons of the selected area.
 */
export function AreaTabs({
  areas,
  selectedId,
  disabled,
  onSelect,
  onMove,
}: {
  areas: TabArea[];
  selectedId: string | null;
  disabled: boolean;
  onSelect: (id: string) => void;
  onMove: (areaId: string, toIndex: number) => void;
}) {
  const boxes = useRef<(HTMLElement | null)[]>([]);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);

  function over(clientX: number, clientY: number, from: number) {
    const rects = boxes.current.slice(0, areas.length).map((el) => el!.getBoundingClientRect());
    return dropIndexAt(rects, clientX, clientY, from);
  }

  return (
    <div>
      <div role="group" aria-label={C.areas.tabs} className="flex flex-wrap gap-2">
        {areas.map((a, i) => {
          const active = a.id === selectedId;
          const target = drag !== null && drag.over === i && drag.from !== i;
          return (
            <div
              key={a.id}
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
                onClick={() => onSelect(a.id)}
                className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-pill pl-4 pr-2"
              >
                {active ? <CheckIcon size={16} aria-hidden="true" /> : null}
                {a.name} <span className="tabular-nums">{a.count}</span>
              </button>
              <span
                aria-hidden="true"
                title={C.areas.drag(a.name)}
                data-drag-handle={a.id}
                onPointerDown={(e) => {
                  if (disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  setDrag({ from: i, over: i });
                }}
                onPointerMove={(e) => {
                  if (drag?.from === i) setDrag({ from: i, over: over(e.clientX, e.clientY, i) });
                }}
                onPointerUp={(e) => {
                  if (drag?.from !== i) return;
                  const to = over(e.clientX, e.clientY, i);
                  setDrag(null);
                  if (to !== i) onMove(a.id, to);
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
          {C.areas.dragging(areas[drag.from]!.name, drag.over + 1, areas.length)}
        </p>
      ) : null}
    </div>
  );
}
