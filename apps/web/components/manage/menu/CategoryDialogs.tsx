"use client";

import { useId, useState, useTransition } from "react";
import type { Station } from "@repo/shared";
import { deleteCategoryAction, upsertCategoryAction } from "@/app/r/[tenant]/manage/menu/actions";
import { MENU_COPY as C } from "@/lib/copy/manage-settings";
import { settingsErrorText } from "@/lib/copy/manage-settings";
import type { MenuAdminCategory } from "@/lib/manage/menu";
import { Button, Input, Label, Modal } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "../FormNotice";
import { selectClass } from "../staff/select-class";

/** Create or edit a category: name and station. Closing and refreshing are the caller's (`onSaved`). */
export function CategoryFormDialog({
  slug,
  category,
  onClose,
  onSaved,
}: {
  slug: string;
  category: MenuAdminCategory | null;
  onClose: () => void;
  onSaved: (name: string) => void;
}) {
  const uid = useId();
  const [name, setName] = useState(category?.name ?? "");
  const [station, setStation] = useState<Station>(category?.station ?? "kitchen");
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [nameError, setNameError] = useState<string | undefined>();
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    setNameError(undefined);
    if (name.trim() === "") {
      setNameError(C.items.nameRequired);
      return;
    }
    start(async () => {
      const res = await upsertCategoryAction(slug, {
        category_id: category?.id ?? null,
        name,
        station,
      });
      if (res.ok) onSaved(res.data.name);
      else setResult(notice("error", settingsErrorText(res.error, res)));
    });
  }

  return (
    <Modal open onClose={onClose} title={category ? C.categories.rename : C.categories.new}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input
          id={`${uid}-name`}
          label={C.categories.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          required
          error={nameError}
        />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-station`}>{C.categories.station}</Label>
          <select
            id={`${uid}-station`}
            value={station}
            onChange={(e) => setStation(e.target.value as Station)}
            aria-describedby={`${uid}-station-note`}
            className={selectClass}
          >
            <option value="kitchen">{C.categories.kitchen}</option>
            <option value="bar">{C.categories.bar}</option>
          </select>
          <p id={`${uid}-station-note`} className="text-body-sm text-ink-muted">
            {C.categories.stationNote}
          </p>
        </div>
        <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            {C.categories.cancel}
          </Button>
          <Button type="submit" loading={pending}>
            {C.categories.save}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Confirm deleting a category. A category with items answers `category_not_empty`: "Move or delete its items first". */
export function DeleteCategoryDialog({
  slug,
  category,
  onClose,
  onDeleted,
}: {
  slug: string;
  category: MenuAdminCategory;
  onClose: () => void;
  onDeleted: (name: string) => void;
}) {
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [pending, start] = useTransition();
  return (
    <Modal open onClose={onClose} title={C.categories.confirmDelete(category.name)}>
      <div className="space-y-4">
        <p className="text-body text-ink-muted">{C.categories.confirmDeleteBody}</p>
        <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            {C.categories.cancel}
          </Button>
          <Button
            variant="danger"
            loading={pending}
            onClick={() => {
              setResult(null);
              start(async () => {
                const res = await deleteCategoryAction(slug, { category_id: category.id });
                if (res.ok) onDeleted(category.name);
                else setResult(notice("error", settingsErrorText(res.error, res)));
              });
            }}
          >
            {C.categories.delete}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
