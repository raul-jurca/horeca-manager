"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { MenuItem } from "@repo/shared";
import {
  moveCategoryAction,
  moveItemAction,
  setItemFeaturedAction,
} from "@/app/r/[tenant]/manage/menu/actions";
import { MENU_COPY as C, settingsErrorText } from "@/lib/copy/manage-settings";
import { featuredToggleInput, filterItems, neighbourIndex } from "@/lib/domain/menu-admin";
import { formatMoney } from "@/lib/format/money";
import type { MenuTabHrefs } from "@/lib/manage/menu-tab-hrefs";
import type { MenuAdminCategory, MenuAdminPageData } from "@/lib/manage/menu";
import {
  AlertIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  Badge,
  Button,
  Card,
  CheckIcon,
  Input,
  StarIcon,
  cn,
} from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "../FormNotice";
import { CategoryTabs } from "./CategoryTabs";
import { MenuTabs } from "./MenuTabs";
import { CategoryFormDialog, DeleteCategoryDialog } from "./CategoryDialogs";
import { DeleteItemDialog, ItemFormDialog } from "./ItemDialogs";

type Dialog =
  | { kind: "item"; item: MenuItem | null }
  | { kind: "deleteItem"; item: MenuItem }
  | { kind: "category"; category: MenuAdminCategory | null }
  | { kind: "deleteCategory"; category: MenuAdminCategory }
  | null;

/**
 * The menu admin page (spec 006 AC 9-13). Client for the dialogs and buttons only; the data comes from the server
 * (`loadMenuAdminPage`) and is reloaded with `router.refresh()` after every change. Reordering uses up and down buttons
 * (touch and keyboard); the database decides what is allowed.
 */
export function MenuAdminView({
  data,
  tabHrefs,
}: {
  data: MenuAdminPageData;
  tabHrefs: MenuTabHrefs;
}) {
  const router = useRouter();
  const { tenant, format, categories, items, total } = data;
  const slug = tenant.slug;
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [moveStatus, setMoveStatus] = useState("");
  const [busy, start] = useTransition();
  const focusAfter = useRef<string[]>([]);

  // The chosen category can disappear (deleted here or elsewhere): fall back to "All".
  const category = categories.find((c) => c.id === selected) ?? null;
  const shown = filterItems(items, category?.id ?? null, query);
  const canReorderItems = category !== null && query.trim() === "";
  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? "";

  // Keep the keyboard on the button that was pressed after a move re-ordered the list.
  useEffect(() => {
    // While a move is still pending its buttons are disabled; wait for the settled page.
    if (busy) return;
    const keys = focusAfter.current;
    focusAfter.current = [];
    // The pressed button first; when the move put the item at an end it is disabled, so the other one.
    for (const key of keys) {
      const el = document.querySelector<HTMLElement>(`[data-focus-key="${key}"]:not(:disabled)`);
      if (el) {
        el.focus();
        return;
      }
    }
  }, [items, categories, busy]);

  function done(text: string) {
    setDialog(null);
    setResult(notice("ok", text));
    router.refresh();
  }
  function fail(
    error: Parameters<typeof settingsErrorText>[0],
    extra?: Parameters<typeof settingsErrorText>[1],
  ) {
    setResult(notice("error", settingsErrorText(error, extra)));
    if (error === "reauth_required" || error === "signed_out" || error === "not_found")
      router.refresh();
  }

  /** Move a category to a 0-based place: one call, from the buttons (a neighbour) or from a drop (any place). */
  function moveCategory(c: MenuAdminCategory, to: number, pressed?: "up" | "down") {
    setResult(null);
    start(async () => {
      const res = await moveCategoryAction(slug, { category_id: c.id, to_index: to });
      if (res.ok) {
        if (pressed)
          focusAfter.current = [
            `cat-${pressed}-${c.id}`,
            `cat-${pressed === "up" ? "down" : "up"}-${c.id}`,
          ];
        setMoveStatus(C.categories.moved(c.name, to + 1, categories.length));
        router.refresh();
      } else fail(res.error, res);
    });
  }

  function moveItem(item: MenuItem, dir: "up" | "down") {
    const siblings = items.filter((i) => i.category_id === item.category_id);
    const to = neighbourIndex(siblings, item.id, dir);
    if (to === null) return;
    setResult(null);
    start(async () => {
      const res = await moveItemAction(slug, { item_id: item.id, to_index: to });
      if (res.ok) {
        focusAfter.current = [
          `item-${dir}-${item.id}`,
          `item-${dir === "up" ? "down" : "up"}-${item.id}`,
        ];
        setMoveStatus(C.items.moved(item.name, to + 1, siblings.length));
        router.refresh();
      } else fail(res.error, res);
    });
  }

  function toggleFeatured(item: MenuItem) {
    setResult(null);
    start(async () => {
      const res = await setItemFeaturedAction(slug, featuredToggleInput(item));
      if (res.ok) {
        focusAfter.current = [`star-${item.id}`];
        setMoveStatus(
          res.data.featured ? C.items.recommendedOn(item.name) : C.items.recommendedOff(item.name),
        );
        router.refresh();
      } else fail(res.error, res);
    });
  }

  const noCategories = categories.length === 0;
  const catIndex = category ? categories.findIndex((c) => c.id === category.id) : -1;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-title font-semibold text-ink">{C.title}</h1>
          <p className="text-body text-ink-muted">{C.count(total)}</p>
        </div>
        <MenuTabs current="products" hrefs={tabHrefs} />
        <Button onClick={() => setDialog({ kind: "item", item: null })} disabled={noCategories}>
          {C.items.new}
        </Button>
      </header>

      <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
      <p role="status" aria-live="polite" className="sr-only">
        {moveStatus}
      </p>

      <Card as="section" aria-labelledby="menu-categories" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="menu-categories" className="text-heading font-semibold text-ink">
            {C.categories.title}
          </h2>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDialog({ kind: "category", category: null })}
          >
            {C.categories.new}
          </Button>
        </div>
        {noCategories ? (
          <p className="text-body text-ink-muted">{C.categories.empty}</p>
        ) : (
          <>
            <CategoryTabs
              categories={categories}
              selectedId={category?.id ?? null}
              total={total}
              disabled={busy}
              onSelect={setSelected}
              onMove={(c, to) => moveCategory(c, to)}
            />
            {category ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-canvas p-3">
                <p className="mr-auto text-body font-medium text-ink">
                  {category.name}{" "}
                  <Badge>
                    {category.station === "bar" ? C.categories.bar : C.categories.kitchen}
                  </Badge>
                </p>
                <Button
                  variant="outline"
                  size="icon"
                  disabled={busy || catIndex === 0}
                  aria-label={C.categories.moveUp(category.name)}
                  data-focus-key={`cat-up-${category.id}`}
                  onClick={() => moveCategory(category, catIndex - 1, "up")}
                >
                  <ArrowUpIcon size={18} aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  disabled={busy || catIndex === categories.length - 1}
                  aria-label={C.categories.moveDown(category.name)}
                  data-focus-key={`cat-down-${category.id}`}
                  onClick={() => moveCategory(category, catIndex + 1, "down")}
                >
                  <ArrowDownIcon size={18} aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setDialog({ kind: "category", category })}
                >
                  {C.categories.rename}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setDialog({ kind: "deleteCategory", category })}
                >
                  {C.categories.delete}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Card>

      <Card as="section" aria-labelledby="menu-items" className="space-y-4">
        <h2 id="menu-items" className="text-heading font-semibold text-ink">
          {C.items.title}
        </h2>
        <div className="max-w-sm">
          <Input
            id="menu-search"
            label={C.items.search}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
        </div>
        {category === null && shown.length > 1 ? (
          <p className="text-body-sm text-ink-muted">{C.items.moveNote}</p>
        ) : null}
        {noCategories ? (
          <p className="text-body text-ink-muted">{C.items.chooseCategory}</p>
        ) : shown.length === 0 ? (
          <p className="text-body text-ink-muted">
            {query.trim() ? C.items.noMatch : C.items.empty}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((item) => {
              const siblings = items.filter((i) => i.category_id === item.category_id);
              const at = siblings.findIndex((i) => i.id === item.id);
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="text-body font-semibold text-ink">{item.name}</p>
                    {item.description ? (
                      <p className="line-clamp-2 text-body-sm text-ink-muted">{item.description}</p>
                    ) : null}
                    <p className="text-body-sm text-ink-muted">{categoryName(item.category_id)}</p>
                    <p
                      className={cn(
                        "mt-1 flex items-center gap-1 text-body-sm font-medium",
                        item.available ? "text-success-ink" : "text-warning-ink",
                      )}
                    >
                      {item.available ? (
                        <CheckIcon size={16} aria-hidden="true" />
                      ) : (
                        <AlertIcon size={16} aria-hidden="true" />
                      )}
                      {item.available ? C.items.availableWord : C.items.unavailableWord}
                    </p>
                  </div>
                  <p className="font-mono text-price tabular-nums text-ink">
                    {formatMoney(item.price_minor, format)}
                  </p>
                  <button
                    type="button"
                    aria-pressed={item.featured}
                    aria-label={C.items.recommendedLabel(item.name)}
                    data-focus-key={`star-${item.id}`}
                    disabled={busy}
                    onClick={() => toggleFeatured(item)}
                    className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-pill border border-line-strong px-3 text-body-sm font-medium text-ink hover:bg-surface-sunken disabled:opacity-50"
                  >
                    <StarIcon
                      size={20}
                      filled={item.featured}
                      className={item.featured ? "text-accent-ink" : "text-ink-muted"}
                    />
                    <span aria-hidden="true">
                      {item.featured ? C.items.recommended : C.items.recommend}
                    </span>
                  </button>
                  <div className="flex items-center gap-2">
                    {canReorderItems ? (
                      <>
                        <Button
                          variant="outline"
                          size="icon"
                          disabled={busy || at === 0}
                          aria-label={C.items.moveUp(item.name)}
                          data-focus-key={`item-up-${item.id}`}
                          onClick={() => moveItem(item, "up")}
                        >
                          <ArrowUpIcon size={18} aria-hidden="true" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          disabled={busy || at === siblings.length - 1}
                          aria-label={C.items.moveDown(item.name)}
                          data-focus-key={`item-down-${item.id}`}
                          onClick={() => moveItem(item, "down")}
                        >
                          <ArrowDownIcon size={18} aria-hidden="true" />
                        </Button>
                      </>
                    ) : null}
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={C.items.editName(item.name)}
                      onClick={() => setDialog({ kind: "item", item })}
                    >
                      {C.items.edit}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {dialog?.kind === "item" ? (
        <ItemFormDialog
          slug={slug}
          item={dialog.item}
          categories={categories}
          defaultCategoryId={category?.id ?? null}
          format={format}
          onClose={() => setDialog(null)}
          onSaved={(name, created) => done(created ? C.items.created(name) : C.items.saved(name))}
          onDelete={
            dialog.item ? () => setDialog({ kind: "deleteItem", item: dialog.item! }) : undefined
          }
        />
      ) : null}
      {dialog?.kind === "deleteItem" ? (
        <DeleteItemDialog
          slug={slug}
          item={dialog.item}
          format={format}
          onClose={() => setDialog(null)}
          onDone={(outcome, name) =>
            done(outcome === "archived" ? C.items.archived(name) : C.items.deleted(name))
          }
        />
      ) : null}
      {dialog?.kind === "category" ? (
        <CategoryFormDialog
          slug={slug}
          category={dialog.category}
          onClose={() => setDialog(null)}
          onSaved={(name) => done(C.categories.saved(name))}
        />
      ) : null}
      {dialog?.kind === "deleteCategory" ? (
        <DeleteCategoryDialog
          slug={slug}
          category={dialog.category}
          onClose={() => setDialog(null)}
          onDeleted={(name) => done(C.categories.deleted(name))}
        />
      ) : null}
    </div>
  );
}
