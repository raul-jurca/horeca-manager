"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { BellIcon, cn } from "@/components/ui";
import { requestsCopy } from "@/lib/copy/requests";
import {
  MAP_BOTTOM_GAP_PX,
  MAP_VIEWPORT_TABLET,
  MIN_MAP_HEIGHT_PX,
  computeMapLayout,
  mapFitViewport,
  tableDensity,
  type Rect,
  type Size,
} from "@/lib/domain/map-geometry";
import type { PosMapArea, PosMapElement, PosMapTable } from "@/lib/pos/types";
import { TableShape } from "./TableShape";
import { stateOfMapTable } from "./table-view";

/** Neutral tokens only; elements are scenery, never a state colour. */
const ELEMENT_CLASSES: Record<PosMapElement["kind"], string> = {
  wall: "bg-line",
  bar: "border-2 border-line-strong bg-surface-sunken text-ink-muted",
  entrance: "border-2 border-dashed border-line-strong bg-canvas text-ink-muted",
};

function MapElementShape({ element, rect }: { element: PosMapElement; rect: Rect }) {
  const vertical = element.height >= element.width * 2;
  return (
    <div
      data-testid="map-element"
      data-kind={element.kind}
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
      className={cn(
        "absolute flex items-center justify-center overflow-hidden rounded-sm text-label font-medium",
        ELEMENT_CLASSES[element.kind],
      )}
    >
      {element.label ? (
        <span className={cn("truncate", vertical && "[writing-mode:vertical-rl]")}>
          {element.label}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Draws one area from its data: scenery (bar, walls, entrance) underneath, tables and stools on
 * top, all positioned on the scaled grid. The grid unit fits the viewport but is never below
 * 44 px; when the canvas is bigger than the viewport the container pans (native scrolling, so
 * touch drag works). The viewport is measured with a ResizeObserver; until then it uses the
 * tablet estimate, so the server render and the first paint match a 10" tablet.
 */
export function AreaCanvas({
  area,
  selectedId,
  onSelect,
  elapsedLabel,
  reservedAt,
  calling,
}: {
  area: PosMapArea;
  selectedId: string | null;
  onSelect: (id: string) => void;
  elapsedLabel: (t: PosMapTable) => string | null;
  /** Table id -> "HH:MM" of a booking starting soon on it. Absent without the reservations feature. */
  reservedAt?: Readonly<Record<string, string>>;
  /**
   * Spec 008 AC 26: tables with an open guest call or extras request get a "Calling" marker (icon and word) that links
   * to the inbox at that table. `href(tableId)` is the inbox URL. Absent without the feature or the role.
   */
  calling?: { ids: ReadonlySet<string>; href: (tableId: string) => string };
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<Size>(MAP_VIEWPORT_TABLET);

  // The map takes the rest of the screen below its own top edge. Measured, not guessed, because
  // the chrome above it varies (demo banner, wrapped area tabs on phones).
  useLayoutEffect(() => {
    const el = holder.current;
    if (!el) return;
    const measure = () => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      const height = Math.max(
        MIN_MAP_HEIGHT_PX,
        Math.floor(window.innerHeight - top - MAP_BOTTOM_GAP_PX),
      );
      const width = Math.floor(el.clientWidth);
      if (width > 0) {
        setViewport((v) => (v.width === width && v.height === height ? v : { width, height }));
      }
    };
    measure();
    // The map's own width changes with the side panel; its top edge moves when anything above it
    // changes height (banner, wrapped area tabs), which only the page body's size reflects.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(document.body);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [area.id]);

  const layout = useMemo(() => computeMapLayout(area, mapFitViewport(viewport)), [area, viewport]);
  // DOM order is tab order: by label, numbers in natural order (S2 before S10).
  const ordered = useMemo(
    () =>
      [...area.tables].sort((a, b) =>
        a.label.localeCompare(b.label, "en", { numeric: true, sensitivity: "base" }),
      ),
    [area.tables],
  );
  const boxes = useMemo(() => new Map(layout.tables.map((b) => [b.id, b])), [layout]);
  const elements = useMemo(() => new Map(layout.elements.map((e) => [e.id, e.rect])), [layout]);

  return (
    <div
      ref={holder}
      data-testid="map-viewport"
      data-pans={layout.pans}
      style={{ height: viewport.height }}
      className="overflow-auto rounded-card bg-surface p-1 ring-1 ring-line"
    >
      <div
        style={{ width: layout.canvas.width, height: layout.canvas.height }}
        className="relative mx-auto"
      >
        <div aria-hidden="true" className="absolute inset-0">
          {area.elements.map((e) => (
            <MapElementShape key={e.id} element={e} rect={elements.get(e.id)!} />
          ))}
        </div>
        {ordered.map((t) => (
          <TableShape
            key={t.id}
            table={t}
            box={boxes.get(t.id)!}
            state={stateOfMapTable(t)}
            elapsed={elapsedLabel(t)}
            reservedAt={reservedAt?.[t.id] ?? null}
            selected={t.id === selectedId}
            onSelect={onSelect}
          />
        ))}
        {calling
          ? ordered
              .filter((t) => calling.ids.has(t.id))
              .map((t) => (
                <CallingMarker
                  key={t.id}
                  label={t.label}
                  box={boxes.get(t.id)!}
                  href={calling.href(t.id)}
                />
              ))
          : null}
      </div>
    </div>
  );
}

/**
 * The "Calling" marker: a link on the tile's top-right corner, at least 44 px, separate from the tile's own button
 * (a link cannot sit inside a button). Bell icon and the word; on a compact tile the word stays for screen readers
 * and the bell carries it visually, as the state word does in `TableShape`. Colour is never the only signal.
 */
function CallingMarker({
  label,
  box,
  href,
}: {
  label: string;
  box: { hit: Rect; drawn: Rect };
  href: string;
}) {
  const wide = tableDensity(box.drawn) === "wide";
  return (
    <div
      style={{ left: box.hit.x, top: box.hit.y, width: box.hit.width }}
      className="pointer-events-none absolute z-10 flex justify-end"
    >
      <Link
        href={href}
        data-testid="calling-marker"
        aria-label={requestsCopy.calling.link(label)}
        className="pointer-events-auto flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md border-2 border-table-attention bg-danger-soft px-1.5 text-label font-semibold text-danger-ink focus-ring"
      >
        <BellIcon size={16} className="shrink-0" />
        <span className={cn(!wide && "sr-only")}>{requestsCopy.calling.word}</span>
      </Link>
    </div>
  );
}
