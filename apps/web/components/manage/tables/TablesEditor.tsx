"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MapElementKind } from "@repo/shared";
import {
  moveAreaAction,
  moveMapElementAction,
  moveTableAction,
  upsertMapElementAction,
  upsertTableAction,
} from "@/app/r/[tenant]/manage/tables/actions";
import {
  TABLES_COPY as C,
  kindWord,
  tablesErrorText,
  type TablesErrorContext,
} from "@/lib/copy/manage-tables";
import {
  DEFAULT_ELEMENT_SIZE,
  DEFAULT_TABLE,
  KEY_SAVE_DELAY_MS,
  firstFreeSpot,
  humanCell,
  keyTarget,
  limitState,
  nextTableLabel,
  placementProblem,
  type ArrowKey,
  type Cell,
} from "@/lib/domain/table-editor";
import type { TablesEditorData, TablesEditorArea } from "@/lib/manage/tables";
import { useTablesChannel } from "@/lib/realtime/use-tables-channel";
import { ArrowDownIcon, ArrowUpIcon, Button, Card } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "../FormNotice";
import { AreaFormDialog, DeleteAreaDialog } from "./AreaDialogs";
import { AreaTabs } from "./AreaTabs";
import { DeleteItemDialog } from "./DeleteItemDialog";
import { EditorCanvas, type Preview } from "./EditorCanvas";
import { ItemPanel, type ElementValues, type TableValues } from "./ItemPanel";
import {
  itemsOf,
  mergeElement,
  mergeRow,
  mergeTable,
  rectOf,
  removeItem,
  sameRef,
  type EditorItem,
  type ItemRef,
} from "./items";

type Dialog =
  | { kind: "area"; edit: boolean }
  | { kind: "deleteArea" }
  | { kind: "deleteItem"; item: EditorItem }
  | null;

/**
 * The 2D table editor (spec 006 AC 14-20, plan 006c C3). Client for the pointer, keyboard and dialogs; the data comes
 * from the server (`loadTablesEditorPage`). Every writer answers the saved row with its next version, which is merged
 * at once; Realtime (`tenant:<id>:tables`) and `router.refresh()` bring in everyone else's changes. A refresh asked
 * for while an item is being dragged (or a keyboard move is waiting to be saved) is held until the drop is settled.
 * The database decides what is allowed; the editor only previews bounds and overlap so a bad drop never leaves the page.
 */
export function TablesEditor({
  data,
  posTablesHref,
}: {
  data: TablesEditorData;
  /** The POS tables path of this tenant (`/r/bistro/pos/tables`); a table's page is `<it>/<tableId>`. */
  posTablesHref: string;
}) {
  const router = useRouter();
  const slug = data.tenant.slug;
  const [seen, setSeen] = useState(data);
  const [areas, setAreas] = useState<TablesEditorArea[]>(data.areas);
  if (data !== seen) {
    setSeen(data);
    setAreas(data.areas);
  }

  const [areaId, setAreaId] = useState<string | null>(null);
  const [selected, setSelected] = useState<ItemRef | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [panelResult, setPanelResult] = useState<FormNoticeValue>(null);
  const [status, setStatus] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);

  const area = areas.find((a) => a.id === areaId) ?? areas[0] ?? null;
  const items = area ? itemsOf(area) : [];
  const selectedItem = items.find((i) => sameRef(i.ref, selected)) ?? null;

  const totals = data.counts;
  const areaLimit = limitState(areas.length, totals.plan.maxAreas, totals.caps.areas);
  const tableCount = areas.reduce((n, a) => n + a.tables.length, 0);
  const tableLimit = limitState(tableCount, null, totals.caps.tables);
  const elementLimit = limitState(
    area?.map_elements.length ?? 0,
    null,
    totals.caps.mapElementsPerArea,
  );

  const errorContext: TablesErrorContext = {
    maxAreas: totals.plan.maxAreas,
    caps: {
      areas: totals.caps.areas,
      tables: totals.caps.tables,
      elements: totals.caps.mapElementsPerArea,
    },
  };

  // --- refresh, held back while something is being moved -------------------------------------------------------
  const active = useRef(false);
  const deferred = useRef(false);
  const refresh = useCallback(() => {
    if (active.current) deferred.current = true;
    else router.refresh();
  }, [router]);
  const release = useCallback(() => {
    active.current = false;
    if (deferred.current) {
      deferred.current = false;
      router.refresh();
    }
  }, [router]);

  const firstSubscribe = useRef(true);
  useTablesChannel(data.tenant.id, refresh, {
    onSubscribed: () => {
      // The first subscription is the page load; later ones missed events in between.
      if (firstSubscribe.current) firstSubscribe.current = false;
      else refresh();
    },
  });

  // --- focus the item that was just added ---------------------------------------------------------------------
  const focusAfter = useRef<string | null>(null);
  useEffect(() => {
    const id = focusAfter.current;
    if (!id) return;
    focusAfter.current = null;
    document.querySelector<HTMLElement>(`[data-item-id="${id}"]`)?.focus();
  }, [areas]);

  // --- moving: pointer drop and keyboard -----------------------------------------------------------------------
  const grid = area
    ? { width: area.grid_width, height: area.grid_height }
    : { width: 4, height: 4 };
  const othersOf = (self: EditorItem) => items.filter((i) => i !== self).map(rectOf);

  function previewAt(item: EditorItem, cell: Cell): Preview {
    const problem = placementProblem(
      { ...cell, width: item.width, height: item.height },
      othersOf(item),
      grid,
    );
    return { ref: item.ref, cell, problem };
  }

  const keyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyPending = useRef<{ ref: ItemRef; cell: Cell } | null>(null);
  const commitRef = useRef<(ref: ItemRef, cell: Cell) => void>(() => {});
  useEffect(
    () => () => {
      if (keyTimer.current) clearTimeout(keyTimer.current);
    },
    [],
  );

  function onPreview(ref: ItemRef, cell: Cell | null) {
    const item = items.find((i) => sameRef(i.ref, ref));
    if (!item || !cell) {
      setPreview(null);
      return;
    }
    setPreview(previewAt(item, cell));
  }

  async function commit(ref: ItemRef, cell: Cell) {
    keyPending.current = null;
    if (keyTimer.current) clearTimeout(keyTimer.current);
    keyTimer.current = null;
    const item = items.find((i) => sameRef(i.ref, ref));
    if (!item || !area || (cell.x === item.x && cell.y === item.y)) {
      setPreview(null);
      release();
      return;
    }
    const problem = previewAt(item, cell).problem;
    if (problem) {
      setPreview(null);
      setResult(notice("error", tablesErrorText("map_conflict", { detail: problem })));
      setStatus(C.canvas.snapBack(item.name));
      release();
      return;
    }
    setSaving(true);
    setResult(null);
    const input = { version: item.version, pos_x: cell.x, pos_y: cell.y };
    const res = item.table
      ? await moveTableAction(slug, { table_id: item.table.id, ...input })
      : await moveMapElementAction(slug, { element_id: item.ref.id, ...input });
    setSaving(false);
    setPreview(null);
    if (res.ok) {
      setAreas((cur) => mergeRow(cur, res.data));
      const at = humanCell(cell);
      setStatus(C.canvas.moved(item.name, at.column, at.row));
    } else {
      setResult(
        notice(
          "error",
          tablesErrorText(res.error, {
            ...errorContext,
            detail: res.detail,
            what: item.table ? "table" : "item",
          }),
        ),
      );
      setStatus(C.canvas.snapBack(item.name));
      if (res.error === "stale_version" || res.error === "not_found") {
        deferred.current = false;
        active.current = false;
        router.refresh();
        return;
      }
    }
    release();
  }
  useEffect(() => {
    commitRef.current = commit;
  });

  function onKey(ref: ItemRef, key: ArrowKey, large: boolean) {
    if (saving) {
      setStatus(C.canvas.saving);
      return;
    }
    const item = items.find((i) => sameRef(i.ref, ref));
    if (!item) return;
    const from = preview && sameRef(preview.ref, ref) ? preview.cell : { x: item.x, y: item.y };
    const { cell, atEdge } = keyTarget(from, key, large, item, grid);
    if (atEdge) {
      setStatus(C.canvas.edge(item.name));
      return;
    }
    active.current = true;
    const next = previewAt(item, cell);
    setPreview(next);
    const at = humanCell(cell);
    setStatus(
      next.problem ? C.canvas.blocked(item.name) : C.canvas.keyMoved(item.name, at.column, at.row),
    );
    keyPending.current = { ref, cell };
    if (keyTimer.current) clearTimeout(keyTimer.current);
    keyTimer.current = setTimeout(() => commitRef.current(ref, cell), KEY_SAVE_DELAY_MS);
  }

  function onKeyFlush(ref: ItemRef) {
    const p = keyPending.current;
    if (p && sameRef(p.ref, ref)) void commit(p.ref, p.cell);
  }

  // --- the panel -----------------------------------------------------------------------------------------------
  async function saveTable(values: TableValues) {
    const t = selectedItem?.table;
    if (!t || !area) return;
    setPanelResult(null);
    setSaving(true);
    const res = await upsertTableAction(slug, {
      table_id: t.id,
      version: t.updated_at,
      area_id: area.id,
      pos_x: t.pos_x,
      pos_y: t.pos_y,
      ...values,
    });
    setSaving(false);
    if (res.ok) {
      setAreas((cur) => mergeTable(cur, res.data));
      setPanelResult(notice("ok", C.panel.saved(res.data.label)));
    } else {
      setPanelResult(
        notice(
          "error",
          tablesErrorText(res.error, {
            ...errorContext,
            detail: res.detail,
            holder: res.holder,
            what: "table",
          }),
        ),
      );
      if (res.error === "stale_version" || res.error === "not_found") refresh();
    }
  }

  async function saveElement(values: ElementValues) {
    const e = selectedItem?.element;
    if (!e || !area) return;
    setPanelResult(null);
    setSaving(true);
    const res = await upsertMapElementAction(slug, {
      element_id: e.id,
      version: e.updated_at,
      area_id: area.id,
      kind: e.kind,
      pos_x: e.pos_x,
      pos_y: e.pos_y,
      ...values,
    });
    setSaving(false);
    if (res.ok) {
      setAreas((cur) => mergeElement(cur, res.data));
      setPanelResult(notice("ok", C.panel.saved(res.data.label ?? kindWord(res.data.kind))));
    } else {
      setPanelResult(
        notice(
          "error",
          tablesErrorText(res.error, { ...errorContext, detail: res.detail, what: "item" }),
        ),
      );
      if (res.error === "stale_version" || res.error === "not_found") refresh();
    }
  }

  async function moveToArea(targetId: string) {
    const item = selectedItem;
    const target = areas.find((a) => a.id === targetId);
    if (!item || !target) return;
    setPanelResult(null);
    // a keyboard move still waiting would write with a version this move is about to replace
    if (keyTimer.current) clearTimeout(keyTimer.current);
    keyTimer.current = null;
    keyPending.current = null;
    setPreview(null);
    release();
    const spot = firstFreeSpot(
      item,
      { width: target.grid_width, height: target.grid_height },
      itemsOf(target).map(rectOf),
    );
    if (!spot) {
      setPanelResult(notice("error", C.panel.noSpotIn(target.name)));
      return;
    }
    setSaving(true);
    const input = { version: item.version, pos_x: spot.x, pos_y: spot.y, area_id: targetId };
    const res = item.table
      ? await moveTableAction(slug, { table_id: item.table.id, ...input })
      : await moveMapElementAction(slug, { element_id: item.ref.id, ...input });
    setSaving(false);
    if (res.ok) {
      setAreas((cur) => mergeRow(cur, res.data));
      setAreaId(targetId);
      focusAfter.current = item.ref.id;
      setResult(notice("ok", C.panel.movedArea(item.title, target.name)));
    } else {
      setPanelResult(
        notice(
          "error",
          tablesErrorText(res.error, {
            ...errorContext,
            detail: res.detail,
            holder: res.holder,
            what: item.table ? "table" : "item",
          }),
        ),
      );
      if (res.error === "stale_version" || res.error === "not_found") refresh();
    }
  }

  // --- adding ----------------------------------------------------------------------------------------------------
  async function addTable() {
    if (!area) return;
    const spot = firstFreeSpot(DEFAULT_TABLE, grid, items.map(rectOf));
    if (!spot) {
      setResult(notice("error", C.add.noRoom));
      return;
    }
    const label = nextTableLabel(areas.flatMap((a) => a.tables.map((t) => t.label)));
    setSaving(true);
    setResult(null);
    const res = await upsertTableAction(slug, {
      table_id: null,
      version: null,
      area_id: area.id,
      label,
      ...DEFAULT_TABLE,
      pos_x: spot.x,
      pos_y: spot.y,
    });
    setSaving(false);
    if (res.ok) {
      setAreas((cur) => mergeTable(cur, res.data));
      setSelected({ type: "table", id: res.data.id });
      setPanelResult(null);
      focusAfter.current = res.data.id;
      setResult(notice("ok", C.add.tableAdded(res.data.label)));
    } else {
      setResult(
        notice("error", tablesErrorText(res.error, { ...errorContext, detail: res.detail })),
      );
    }
  }

  async function addElement(kind: MapElementKind) {
    if (!area) return;
    const size = DEFAULT_ELEMENT_SIZE[kind];
    const spot = firstFreeSpot(size, grid, items.map(rectOf));
    if (!spot) {
      setResult(notice("error", C.add.noRoom));
      return;
    }
    setSaving(true);
    setResult(null);
    const res = await upsertMapElementAction(slug, {
      element_id: null,
      version: null,
      area_id: area.id,
      kind,
      label: null,
      ...size,
      pos_x: spot.x,
      pos_y: spot.y,
    });
    setSaving(false);
    if (res.ok) {
      setAreas((cur) => mergeElement(cur, res.data));
      setSelected({ type: "element", id: res.data.id });
      setPanelResult(null);
      focusAfter.current = res.data.id;
      setResult(notice("ok", C.add.elementAdded(kindWord(kind).toLowerCase())));
    } else {
      setResult(
        notice("error", tablesErrorText(res.error, { ...errorContext, detail: res.detail })),
      );
    }
  }

  // --- areas -----------------------------------------------------------------------------------------------------
  async function moveArea(id: string, to: number) {
    const a = areas.find((x) => x.id === id);
    if (!a) return;
    setResult(null);
    setSaving(true);
    const res = await moveAreaAction(slug, { area_id: id, to_index: to });
    setSaving(false);
    if (res.ok) {
      const order = res.data.map((r) => r.id);
      setAreas((cur) => [...cur].sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id)));
      setStatus(C.areas.moved(a.name, order.indexOf(id) + 1, order.length));
      refresh();
    } else {
      setResult(notice("error", tablesErrorText(res.error, errorContext)));
      if (res.error === "not_found") refresh();
    }
  }

  const areaIndex = area ? areas.findIndex((a) => a.id === area.id) : -1;
  const busy = saving;
  const otherAreas = areas
    .filter((a) => a.id !== area?.id)
    .map((a) => ({ id: a.id, name: a.name }));

  const reasons: string[] = [];
  if (tableLimit.reached) reasons.push(C.limits.tables(tableLimit.limit));
  if (elementLimit.reached) reasons.push(C.limits.elements(elementLimit.limit));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-title font-semibold text-ink">{C.title}</h1>
          <p className="text-body text-ink-muted">{C.intro}</p>
          <p className="tn flex flex-wrap gap-x-4 text-body-sm font-medium text-ink-muted">
            <span>{C.counts.areas(areaLimit)}</span>
            <span>{C.counts.tables(tableLimit)}</span>
            {area ? <span>{C.counts.elements(elementLimit)}</span> : null}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Button
            onClick={() => setDialog({ kind: "area", edit: false })}
            disabled={areaLimit.reached}
            aria-describedby={areaLimit.reached ? "tables-area-limit" : undefined}
          >
            {C.areas.new}
          </Button>
          {areaLimit.reached ? (
            <p id="tables-area-limit" className="max-w-xs text-right text-body-sm text-ink-muted">
              {areaLimit.source === "plan"
                ? C.limits.areasPlan(areaLimit.limit)
                : C.limits.areasCap(areaLimit.limit)}
            </p>
          ) : null}
        </div>
      </header>

      <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>

      {area === null ? (
        <Card as="section" aria-labelledby="tables-empty">
          <h2 id="tables-empty" className="text-heading font-semibold text-ink">
            {C.areas.title}
          </h2>
          <p className="mt-2 text-body text-ink-muted">{C.areas.empty}</p>
        </Card>
      ) : (
        <>
          <Card as="section" aria-labelledby="tables-areas" className="space-y-4">
            <h2 id="tables-areas" className="sr-only">
              {C.areas.title}
            </h2>
            <AreaTabs
              areas={areas.map((a) => ({ id: a.id, name: a.name, count: a.tables.length }))}
              selectedId={area.id}
              disabled={busy}
              onSelect={(id) => {
                setAreaId(id);
                setSelected(null);
              }}
              onMove={(id, to) => void moveArea(id, to)}
            />
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-canvas p-3">
              <p className="mr-auto text-body font-medium text-ink">
                {area.name}{" "}
                <span className="tn text-body-sm text-ink-muted">
                  {area.grid_width} × {area.grid_height}
                </span>
              </p>
              <Button
                variant="outline"
                size="icon"
                disabled={busy || areaIndex === 0}
                aria-label={C.areas.moveUp(area.name)}
                onClick={() => void moveArea(area.id, areaIndex - 1)}
              >
                <ArrowUpIcon size={18} aria-hidden="true" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                disabled={busy || areaIndex === areas.length - 1}
                aria-label={C.areas.moveDown(area.name)}
                onClick={() => void moveArea(area.id, areaIndex + 1)}
              >
                <ArrowDownIcon size={18} aria-hidden="true" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDialog({ kind: "area", edit: true })}
              >
                {C.areas.rename}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setDialog({ kind: "deleteArea" })}>
                {C.areas.delete}
              </Button>
            </div>
          </Card>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start">
            <Card as="section" aria-labelledby="tables-canvas" className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="tables-canvas" className="text-heading font-semibold text-ink">
                  {area.name}
                </h2>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={busy || tableLimit.reached}
                    aria-describedby={reasons.length ? "tables-add-reasons" : undefined}
                    onClick={() => void addTable()}
                  >
                    {C.add.table}
                  </Button>
                  {(["bar", "wall", "entrance"] as const).map((kind) => (
                    <Button
                      key={kind}
                      variant="outline"
                      size="sm"
                      disabled={busy || elementLimit.reached}
                      aria-describedby={reasons.length ? "tables-add-reasons" : undefined}
                      onClick={() => void addElement(kind)}
                    >
                      {C.add[kind]}
                    </Button>
                  ))}
                </div>
              </div>
              {reasons.length ? (
                <p id="tables-add-reasons" className="text-body-sm text-ink-muted">
                  {reasons.join(" ")}
                </p>
              ) : null}
              <EditorCanvas
                area={area}
                items={items}
                selected={selectedItem?.ref ?? null}
                preview={preview}
                disabled={busy}
                onSelect={(ref) => {
                  setSelected(ref);
                  setPanelResult(null);
                }}
                onPreview={onPreview}
                onCommit={(ref, cell) => void commit(ref, cell)}
                onKey={onKey}
                onKeyFlush={onKeyFlush}
                onDragActive={(on) => {
                  if (on) active.current = true;
                  else release();
                }}
              />
              <p id="tables-canvas-help" className="text-body-sm text-ink-muted">
                {C.canvas.help}
              </p>
              {items.length === 0 ? (
                <p className="text-body text-ink-muted">{C.canvas.emptyArea}</p>
              ) : (
                <details className="rounded-lg bg-canvas p-3">
                  <summary className="focus-ring flex min-h-11 cursor-pointer items-center text-body font-medium text-ink">
                    {C.canvas.listTitle} ({items.length})
                  </summary>
                  <p className="text-body-sm text-ink-muted">{C.canvas.listNote}</p>
                  <ul className="mt-2 divide-y divide-line">
                    {items.map((i) => {
                      const at = humanCell(i);
                      const on = sameRef(i.ref, selectedItem?.ref ?? null);
                      return (
                        <li key={`${i.ref.type}-${i.ref.id}`}>
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => {
                              setSelected(i.ref);
                              setPanelResult(null);
                            }}
                            className="focus-ring flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-2 text-left text-body text-ink hover:bg-surface-sunken"
                          >
                            <span>{i.name}</span>
                            <span className="text-body-sm text-ink-muted">
                              {on ? `${C.canvas.selected} · ` : ""}
                              {C.canvas.at(at.column, at.row)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
            </Card>

            <Card as="aside" aria-label={C.panel.title} className="min-w-0 lg:sticky lg:top-4">
              {selectedItem && area ? (
                <ItemPanel
                  key={`${selectedItem.ref.id}-${selectedItem.version}`}
                  item={selectedItem}
                  areaName={area.name}
                  areas={otherAreas}
                  busy={busy}
                  result={panelResult}
                  onSaveTable={(v) => void saveTable(v)}
                  onSaveElement={(v) => void saveElement(v)}
                  onMoveToArea={(id) => void moveToArea(id)}
                  onDelete={() => setDialog({ kind: "deleteItem", item: selectedItem })}
                />
              ) : (
                <p className="text-body text-ink-muted">{C.panel.none}</p>
              )}
            </Card>
          </div>
        </>
      )}

      {dialog?.kind === "area" ? (
        <AreaFormDialog
          slug={slug}
          area={dialog.edit ? area : null}
          errorContext={errorContext}
          onClose={() => setDialog(null)}
          onSaved={(saved, created) => {
            setDialog(null);
            setAreas((cur) =>
              created
                ? [...cur, { ...saved, tables: [], map_elements: [] }]
                : cur.map((a) => (a.id === saved.id ? { ...a, ...saved } : a)),
            );
            if (created) {
              setAreaId(saved.id);
              setSelected(null);
            }
            setResult(
              notice("ok", created ? C.areas.created(saved.name) : C.areas.saved(saved.name)),
            );
            refresh();
          }}
        />
      ) : null}
      {dialog?.kind === "deleteArea" && area ? (
        <DeleteAreaDialog
          slug={slug}
          area={area}
          tables={area.tables.length}
          elements={area.map_elements.length}
          onClose={() => setDialog(null)}
          onDeleted={(name) => {
            setDialog(null);
            setAreas((cur) => cur.filter((a) => a.id !== area.id));
            setAreaId(null);
            setSelected(null);
            setResult(notice("ok", C.areas.deleted(name)));
            refresh();
          }}
        />
      ) : null}
      {dialog?.kind === "deleteItem" ? (
        <DeleteItemDialog
          slug={slug}
          item={dialog.item}
          orderHref={`${posTablesHref}/${dialog.item.ref.id}`}
          onClose={() => setDialog(null)}
          onDone={(outcome) => {
            const item = dialog.item;
            setDialog(null);
            setAreas((cur) => removeItem(cur, item.ref));
            setSelected(null);
            const text =
              outcome === "archived" ? C.del.archived(item.title) : C.del.deleted(item.title);
            setResult(notice("ok", text));
            refresh();
          }}
        />
      ) : null}
    </div>
  );
}
