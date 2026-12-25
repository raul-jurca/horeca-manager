"use client";

import { useEffect, useId, useState, useTransition } from "react";
import {
  ALLERGENS,
  DIETARY,
  MAX_PRICE_MINOR,
  type AllergenCode,
  type DietaryCode,
  type MenuItem,
  type TenantMoneyFormat,
} from "@repo/shared";
import { deleteItemAction, upsertItemAction } from "@/app/r/[tenant]/manage/menu/actions";
import { MENU_COPY as C, settingsErrorText } from "@/lib/copy/manage-settings";
import { priceInputText } from "@/lib/domain/menu-admin";
import { formatMoney, parseMoneyInput } from "@/lib/format/money";
import type { MenuAdminCategory } from "@/lib/manage/menu";
import { Button, FieldError, Input, Label, Modal } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "../FormNotice";
import { selectClass } from "../staff/select-class";

/** Create (`item` null) or edit an item. The price is typed in the restaurant's format and stored in minor units. */
export function ItemFormDialog({
  slug,
  item,
  categories,
  defaultCategoryId,
  format,
  onClose,
  onSaved,
  onDelete,
}: {
  slug: string;
  item: MenuItem | null;
  categories: MenuAdminCategory[];
  defaultCategoryId: string | null;
  format: TenantMoneyFormat;
  onClose: () => void;
  onSaved: (name: string, created: boolean) => void;
  onDelete?: () => void;
}) {
  const uid = useId();
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [categoryId, setCategoryId] = useState(
    item?.category_id ?? defaultCategoryId ?? categories[0]?.id ?? "",
  );
  const [price, setPrice] = useState(item ? priceInputText(item.price_minor, format) : "");
  const [available, setAvailable] = useState(item?.available ?? true);
  const [featured, setFeatured] = useState(item?.featured ?? false);
  const [allergens, setAllergens] = useState<AllergenCode[]>(item?.allergens ?? []);
  const [dietary, setDietary] = useState<DietaryCode[]>(item?.dietary ?? []);
  const [errors, setErrors] = useState<{
    name?: string;
    price?: string;
    description?: string;
    category?: string;
  }>({});
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [pending, start] = useTransition();
  const [focusField, setFocusField] = useState<{ field: string; id: number } | null>(null);
  // After the result line (a child, whose effect runs first), the field the server named takes focus.
  useEffect(() => {
    if (focusField) document.getElementById(`${uid}-${focusField.field}`)?.focus();
  }, [focusField, uid]);
  const example = priceInputText(1400, format);

  const toggle = <T,>(list: T[], v: T, on: boolean) =>
    on ? [...list, v] : list.filter((x) => x !== v);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    const next: { name?: string; price?: string } = {};
    if (name.trim() === "") next.name = C.items.nameRequired;
    const parsed = parseMoneyInput(price, format, format.currency);
    if (!parsed.ok) next.price = C.items.priceInvalid(example);
    else if (parsed.minor > MAX_PRICE_MINOR) next.price = C.items.priceTooHigh;
    setErrors(next);
    if (next.name || next.price || !parsed.ok) return;
    start(async () => {
      const res = await upsertItemAction(slug, {
        item_id: item?.id ?? null,
        category_id: categoryId,
        name,
        description,
        price_minor: parsed.minor,
        allergens,
        dietary,
        available,
        featured,
      });
      if (res.ok) {
        onSaved(res.data.name, item === null);
        return;
      }
      if (res.error === "invalid_input") {
        const named: Record<
          string,
          { name?: string; price?: string; description?: string; category?: string }
        > = {
          price_minor: { price: C.items.priceInvalid(example) },
          name: { name: C.items.nameRequired },
          description: { description: C.items.descriptionInvalid },
          category_id: { category: C.items.categoryInvalid },
        };
        const next = named[res.detail ?? ""];
        if (next) {
          setErrors(next);
          const field = Object.keys(next)[0]!;
          setFocusField({ field, id: Date.now() });
        }
      }
      setResult(notice("error", settingsErrorText(res.error, res)));
    });
  }

  return (
    <Modal open onClose={onClose} title={item ? C.items.editName(item.name) : C.items.new}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input
          id={`${uid}-name`}
          label={C.items.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          required
          error={errors.name}
        />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-description`}>{C.items.description}</Label>
          <textarea
            id={`${uid}-description`}
            value={description}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={errors.description ? `${uid}-description-error` : undefined}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={1000}
            rows={3}
            className="rounded-field border border-line-strong bg-surface px-4 py-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          />
          <FieldError id={`${uid}-description-error`}>{errors.description}</FieldError>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            id={`${uid}-price`}
            label={`${C.items.price} (${format.currency_symbol})`}
            hint={`e.g. ${example}`}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            required
            error={errors.price}
            className="font-mono tabular-nums"
          />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${uid}-category`}>{C.items.category}</Label>
            <select
              id={`${uid}-category`}
              value={categoryId}
              aria-invalid={errors.category ? true : undefined}
              aria-describedby={errors.category ? `${uid}-category-error` : undefined}
              onChange={(e) => setCategoryId(e.target.value)}
              className={selectClass}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <FieldError id={`${uid}-category-error`}>{errors.category}</FieldError>
          </div>
        </div>
        <div className="space-y-1">
          <label className="flex min-h-11 items-center gap-3 text-body text-ink">
            <input
              type="checkbox"
              className="size-6 accent-brand"
              checked={available}
              onChange={(e) => setAvailable(e.target.checked)}
              aria-describedby={`${uid}-available-hint`}
            />
            {C.items.available}
          </label>
          <p id={`${uid}-available-hint`} className="text-body-sm text-ink-muted">
            {C.items.availableHint}
          </p>
          <label className="flex min-h-11 items-center gap-3 text-body text-ink">
            <input
              type="checkbox"
              className="size-6 accent-brand"
              checked={featured}
              onChange={(e) => setFeatured(e.target.checked)}
              aria-describedby={`${uid}-featured-hint`}
            />
            {C.items.recommended}
          </label>
          <p id={`${uid}-featured-hint`} className="text-body-sm text-ink-muted">
            {C.items.recommendedHint}
          </p>
        </div>
        <fieldset className="space-y-1">
          <legend className="text-body-sm font-medium text-ink">{C.items.dietary}</legend>
          <div className="flex flex-wrap gap-x-5">
            {DIETARY.map((d) => (
              <label key={d.code} className="flex min-h-11 items-center gap-2 text-body text-ink">
                <input
                  type="checkbox"
                  className="size-5 accent-brand"
                  checked={dietary.includes(d.code)}
                  onChange={(e) => setDietary((l) => toggle(l, d.code, e.target.checked))}
                />
                {d.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-1">
          <legend className="text-body-sm font-medium text-ink">{C.items.allergens}</legend>
          <div className="grid grid-cols-2 gap-x-4">
            {ALLERGENS.map((a) => (
              <label key={a.code} className="flex min-h-11 items-center gap-2 text-body text-ink">
                <input
                  type="checkbox"
                  className="size-5 accent-brand"
                  checked={allergens.includes(a.code)}
                  onChange={(e) => setAllergens((l) => toggle(l, a.code, e.target.checked))}
                />
                {a.label}
              </label>
            ))}
          </div>
        </fieldset>
        <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
        <div className="flex flex-wrap justify-between gap-3">
          {onDelete ? (
            <Button variant="outline" onClick={onDelete}>
              {C.items.delete}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={onClose}>
              {C.items.cancel}
            </Button>
            <Button type="submit" loading={pending}>
              {C.items.save}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/** Confirm deleting an item. The answer says which happened: deleted, or archived because it was ordered before. */
export function DeleteItemDialog({
  slug,
  item,
  format,
  onClose,
  onDone,
}: {
  slug: string;
  item: MenuItem;
  format: TenantMoneyFormat;
  onClose: () => void;
  onDone: (outcome: "deleted" | "archived", name: string) => void;
}) {
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [pending, start] = useTransition();
  return (
    <Modal open onClose={onClose} title={C.items.deleteTitle(item.name)}>
      <div className="space-y-4">
        <p className="text-body text-ink-muted">
          <span className="font-mono tabular-nums">{formatMoney(item.price_minor, format)}</span>
          {" · "}
          {C.items.deleteBody}
        </p>
        <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            {C.items.cancel}
          </Button>
          <Button
            variant="danger"
            loading={pending}
            onClick={() => {
              setResult(null);
              start(async () => {
                const res = await deleteItemAction(slug, { item_id: item.id });
                if (res.ok) onDone(res.data, item.name);
                else setResult(notice("error", settingsErrorText(res.error, res)));
              });
            }}
          >
            {C.items.deleteConfirm}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
