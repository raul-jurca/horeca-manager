"use client";

import { useId, useState, useTransition } from "react";
import type { Area } from "@repo/shared";
import { AREA_GRID_MAX, AREA_GRID_MIN } from "@repo/shared";
import { deleteAreaAction, upsertAreaAction } from "@/app/r/[tenant]/manage/tables/actions";
import {
  TABLES_COPY as C,
  tablesErrorText,
  type TablesErrorContext,
} from "@/lib/copy/manage-tables";
import { Button, Input, Modal } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "../FormNotice";
import { PendingButton } from "../PendingButton";

const validSize = (v: string) => {
  const n = Number(v);
  return v.trim() !== "" && Number.isInteger(n) && n >= AREA_GRID_MIN && n <= AREA_GRID_MAX;
};

/** Create or edit an area: name and grid size. Closing and refreshing are the caller's (`onSaved`). */
export function AreaFormDialog({
  slug,
  area,
  errorContext,
  onClose,
  onSaved,
}: {
  slug: string;
  area: Area | null;
  errorContext: TablesErrorContext;
  onClose: () => void;
  onSaved: (saved: Area, created: boolean) => void;
}) {
  const uid = useId();
  const [name, setName] = useState(area?.name ?? "");
  const [width, setWidth] = useState(String(area?.grid_width ?? 12));
  const [height, setHeight] = useState(String(area?.grid_height ?? 8));
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [errors, setErrors] = useState<{ name?: string; width?: string; height?: string }>({});
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    const next = {
      ...(name.trim() === "" ? { name: C.areas.nameRequired } : {}),
      ...(validSize(width) ? {} : { width: C.areas.sizeRange }),
      ...(validSize(height) ? {} : { height: C.areas.sizeRange }),
    };
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    start(async () => {
      const res = await upsertAreaAction(slug, {
        area_id: area?.id ?? null,
        version: area?.updated_at ?? null,
        name,
        grid_width: Number(width),
        grid_height: Number(height),
      });
      if (res.ok) onSaved(res.data, area === null);
      else
        setResult(
          notice(
            "error",
            tablesErrorText(res.error, { ...errorContext, detail: res.detail, what: "area" }),
          ),
        );
    });
  }

  return (
    <Modal open onClose={onClose} title={area ? C.areas.rename : C.areas.new}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input
          id={`${uid}-name`}
          label={C.areas.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          required
          error={errors.name}
        />
        <div className="grid grid-cols-2 gap-3">
          <Input
            id={`${uid}-w`}
            label={C.areas.gridWidth}
            type="number"
            inputMode="numeric"
            min={AREA_GRID_MIN}
            max={AREA_GRID_MAX}
            value={width}
            onChange={(e) => setWidth(e.target.value)}
            required
            error={errors.width}
          />
          <Input
            id={`${uid}-h`}
            label={C.areas.gridHeight}
            type="number"
            inputMode="numeric"
            min={AREA_GRID_MIN}
            max={AREA_GRID_MAX}
            value={height}
            onChange={(e) => setHeight(e.target.value)}
            required
            error={errors.height}
          />
        </div>
        <p className="text-body-sm text-ink-muted">{C.areas.gridNote}</p>
        <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            {C.areas.cancel}
          </Button>
          <PendingButton
            type="submit"
            pending={pending}
            pendingLabel={area ? C.areas.saving : C.areas.creating}
          >
            {area ? C.areas.save : C.areas.create}
          </PendingButton>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Confirm deleting an area. An area with tables or map elements is refused: the dialog says what is in it (counted from
 * the loaded plan) and keeps the button off; the database answers `area_not_empty` for the same case anyway.
 */
export function DeleteAreaDialog({
  slug,
  area,
  tables,
  elements,
  onClose,
  onDeleted,
}: {
  slug: string;
  area: Area;
  tables: number;
  elements: number;
  onClose: () => void;
  onDeleted: (name: string) => void;
}) {
  const [result, setResult] = useState<FormNoticeValue>(null);
  // Set when the database says the area is not empty although the loaded plan showed it empty.
  const [refused, setRefused] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const notEmpty = tables > 0 || elements > 0 || refused !== null;
  return (
    <Modal open onClose={onClose} title={C.areas.confirmDelete(area.name)}>
      <div className="space-y-4">
        <p className="text-body text-ink-muted">
          {refused ??
            (notEmpty ? C.areas.notEmpty(area.name, tables, elements) : C.areas.deleteBody)}
        </p>
        <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            {C.areas.cancel}
          </Button>
          <PendingButton
            variant="danger"
            pending={pending}
            pendingLabel={C.areas.deleting}
            disabled={notEmpty}
            onClick={() => {
              setResult(null);
              start(async () => {
                const res = await deleteAreaAction(slug, { area_id: area.id });
                if (res.ok) onDeleted(area.name);
                else if (res.error === "area_not_empty")
                  setRefused(C.areas.notEmptyKind(area.name, res.detail));
                else setResult(notice("error", tablesErrorText(res.error, { detail: res.detail })));
              });
            }}
          >
            {C.areas.delete}
          </PendingButton>
        </div>
      </div>
    </Modal>
  );
}
