"use client";

import { useId, useState } from "react";
import {
  MAP_ELEMENT_LABEL_MAX,
  MAP_ELEMENT_SIZE_MAX,
  TABLE_LABEL_MAX,
  TABLE_SEATS_MAX,
  TABLE_SIZE_MAX,
} from "@repo/shared";
import type { TableShape } from "@repo/shared";
import { TABLES_COPY as C, kindWord } from "@/lib/copy/manage-tables";
import { applyShapeRules, humanCell } from "@/lib/domain/table-editor";
import { Button, Input, Label } from "@/components/ui";
import { FormNotice, type FormNoticeValue } from "../FormNotice";
import { selectClass } from "../staff/select-class";
import type { EditorItem } from "./items";

const whole = (v: string, min: number, max: number) => {
  const n = Number(v);
  return v.trim() !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export type TableValues = {
  label: string;
  seats: number;
  shape: TableShape;
  width: number;
  height: number;
};
export type ElementValues = { label: string; width: number; height: number };

/**
 * The side panel of the selected item (spec 006 AC 15): label, seats, shape, size, area and delete. A form that saves
 * every field at once with the version it read; `key` it by id and version so a reload resets it. The editor decides
 * what saving and moving do; the panel validates the shape of the numbers and says so next to the field.
 */
export function ItemPanel({
  item,
  areaName,
  areas,
  busy,
  result,
  onSaveTable,
  onSaveElement,
  onMoveToArea,
  onDelete,
}: {
  item: EditorItem;
  areaName: string;
  /** The other areas: where it can move to. */
  areas: { id: string; name: string }[];
  busy: boolean;
  result: FormNoticeValue;
  onSaveTable: (v: TableValues) => void;
  onSaveElement: (v: ElementValues) => void;
  onMoveToArea: (areaId: string) => void;
  onDelete: () => void;
}) {
  const uid = useId();
  const table = item.table;
  const [label, setLabel] = useState(table?.label ?? item.element?.label ?? "");
  const [seats, setSeats] = useState(String(table?.seats ?? 1));
  const [shape, setShape] = useState<TableShape>(table?.shape ?? "square");
  const [width, setWidth] = useState(String(item.width));
  const [height, setHeight] = useState(String(item.height));
  const [target, setTarget] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const others = areas;
  const sizeMax = table ? TABLE_SIZE_MAX : MAP_ELEMENT_SIZE_MAX;
  const stool = table !== null && shape === "stool";
  const at = humanCell(item);

  function onShape(next: TableShape) {
    setShape(next);
    const v = applyShapeRules(
      {
        shape: next,
        width: Number(width) || 1,
        height: Number(height) || 1,
        seats: Number(seats) || 1,
      },
      "shape",
    );
    setWidth(String(v.width));
    setHeight(String(v.height));
    setSeats(String(v.seats));
  }
  function onSize(which: "width" | "height", value: string) {
    if (which === "width") setWidth(value);
    else setHeight(value);
    if (table && shape === "square") {
      // equal sides: the other one follows
      if (which === "width") setHeight(value);
      else setWidth(value);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const w = whole(width, 1, sizeMax);
    const h = whole(height, 1, sizeMax);
    const next: Record<string, string> = {};
    if (table && label.trim() === "") next.label = C.panel.labelRequired;
    const s = table ? whole(seats, 1, TABLE_SEATS_MAX) : 1;
    if (table && s === null) next.seats = C.panel.seatsRange;
    if (w === null) next.width = C.panel.sizeRange.replace("{max}", String(sizeMax));
    if (h === null) next.height = C.panel.sizeRange.replace("{max}", String(sizeMax));
    setErrors(next);
    if (Object.keys(next).length > 0 || w === null || h === null) return;
    if (table) onSaveTable({ label, seats: s!, shape, width: w, height: h });
    else onSaveElement({ label, width: w, height: h });
  }

  return (
    <section aria-labelledby={`${uid}-title`} className="space-y-4">
      <div>
        <h2 id={`${uid}-title`} className="text-heading font-semibold text-ink">
          {table ? C.panel.table : item.element ? kindWord(item.element.kind) : ""} {item.title}
        </h2>
        <p className="text-body-sm text-ink-muted">
          {areaName} · {C.panel.position(at.column, at.row)}
        </p>
      </div>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <Input
          id={`${uid}-label`}
          label={table ? C.panel.label : C.panel.elementLabel}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={table ? TABLE_LABEL_MAX : MAP_ELEMENT_LABEL_MAX}
          required={table !== null}
          error={errors.label}
        />
        {table ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Input
                id={`${uid}-seats`}
                label={C.panel.seats}
                type="number"
                inputMode="numeric"
                min={1}
                max={TABLE_SEATS_MAX}
                value={seats}
                disabled={stool}
                onChange={(e) => setSeats(e.target.value)}
                required
                error={errors.seats}
              />
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${uid}-shape`}>{C.panel.shape}</Label>
                <select
                  id={`${uid}-shape`}
                  value={shape}
                  onChange={(e) => onShape(e.target.value as TableShape)}
                  className={selectClass}
                  style={{ minHeight: 52 }}
                >
                  <option value="square">{C.panel.shapes.square}</option>
                  <option value="rectangle">{C.panel.shapes.rectangle}</option>
                  <option value="stool">{C.panel.shapes.stool}</option>
                </select>
              </div>
            </div>
            {shape !== "rectangle" ? (
              <p className="text-body-sm text-ink-muted">
                {stool ? C.panel.stoolNote : C.panel.squareNote}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-body-sm text-ink-muted">
            {C.panel.kind}: {item.element ? kindWord(item.element.kind) : ""}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Input
            id={`${uid}-w`}
            label={C.panel.width}
            type="number"
            inputMode="numeric"
            min={1}
            max={sizeMax}
            value={width}
            disabled={stool}
            onChange={(e) => onSize("width", e.target.value)}
            required
            error={errors.width}
          />
          <Input
            id={`${uid}-h`}
            label={C.panel.height}
            type="number"
            inputMode="numeric"
            min={1}
            max={sizeMax}
            value={height}
            disabled={stool}
            onChange={(e) => onSize("height", e.target.value)}
            required
            error={errors.height}
          />
        </div>
        <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
        <Button type="submit" loading={busy} className="w-full">
          {C.panel.save}
        </Button>
      </form>

      <div className="space-y-2 border-t border-line pt-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-area`}>{C.panel.moveToArea}</Label>
          <div className="flex gap-2">
            <select
              id={`${uid}-area`}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              disabled={others.length === 0}
              aria-describedby={others.length === 0 ? `${uid}-area-note` : undefined}
              className={`${selectClass} min-w-0 flex-1`}
            >
              <option value="">{C.panel.area}…</option>
              {others.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <Button
              variant="outline"
              size="sm"
              disabled={busy || target === ""}
              onClick={() => onMoveToArea(target)}
            >
              {C.panel.moveHere}
            </Button>
          </div>
          {others.length === 0 ? (
            <p id={`${uid}-area-note`} className="text-body-sm text-ink-muted">
              {C.panel.oneArea}
            </p>
          ) : null}
        </div>
        <Button variant="outline" onClick={onDelete} className="w-full">
          {C.panel.delete} {item.title}
        </Button>
      </div>
    </section>
  );
}
