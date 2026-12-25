"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  PUBLIC_PAGE_MENU_DEFAULT_TITLE,
  PUBLIC_PAGE_MENU_MAX_ITEMS as MAX,
  PUBLIC_PAGE_MENU_TITLE_MAX,
  type PublicPageMenuAdminView,
} from "@repo/shared";
import { publishPublicPageMenuAction } from "@/app/r/[tenant]/manage/menu/actions";
import { MENU_COPY, PUBLIC_MENU_COPY as C, settingsErrorText } from "@/lib/copy/manage-settings";
import {
  addDish,
  draftTitle,
  isDirty,
  moveDish,
  removeDish,
  type PublicMenuDraft,
} from "@/lib/domain/public-menu-draft";
import { matchesSearch } from "@/lib/domain/search-text";
import { formatMoney } from "@/lib/format/money";
import type { MenuTabHrefs } from "@/lib/manage/menu-tab-hrefs";
import type { PublicMenuAdminPageData } from "@/lib/manage/public-menu";
import { MenuHighlights } from "@/components/public/MenuHighlights";
import {
  AlertIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  Button,
  Card,
  CheckIcon,
  Input,
  Modal,
  SearchIcon,
  cn,
} from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "../FormNotice";
import { MenuTabs } from "./MenuTabs";
import { useLeaveGuard } from "./useLeaveGuard";

type Dish = {
  id: string;
  name: string;
  description: string | null;
  price_minor: number;
  currency: string;
  allergens: PublicPageMenuAdminView["items"][number]["allergens"];
  dietary: PublicPageMenuAdminView["items"][number]["dietary"];
  available: boolean;
  category_id: string;
};

const asDraft = (v: PublicPageMenuAdminView): PublicMenuDraft => ({
  shown: v.shown,
  title: v.title ?? "",
  ids: v.items.map((i) => i.id),
});

/**
 * The menu on the public page (spec 006 AC 13a, design screen 13b). Client for the draft only: the picked dishes, their
 * order, the toggle and the title live here until "Publish" sends them in one Server Action call (`router.refresh()`
 * follows). "Discard" goes back to the last published state. With unpublished changes, leaving asks first
 * (`useLeaveGuard`). Ordering uses buttons (touch and keyboard), like the products page. The rules (limit, order,
 * accents) are in `lib/domain`.
 */
export function PublicMenuEditor({
  data,
  publicHref,
  tabHrefs,
}: {
  data: PublicMenuAdminPageData;
  publicHref: string;
  tabHrefs: MenuTabHrefs;
}) {
  const router = useRouter();
  const { tenant, format, categories, items, view } = data;
  const slug = tenant.slug;

  const [published, setPublished] = useState<PublicMenuDraft>(() => asDraft(view));
  const [draft, setDraft] = useState<PublicMenuDraft>(() => asDraft(view));
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [status, setStatus] = useState("");
  const [busy, start] = useTransition();
  const focusAfter = useRef<string[]>([]);
  const pickedHeading = useRef<HTMLHeadingElement>(null);

  const dirty = isDirty(draft, published);
  const guard = useLeaveGuard(dirty);

  // The menu as it is now (name, price, availability); the admin view covers a dish the list no longer has.
  const dishes = useMemo(() => {
    const map = new Map<string, Dish>();
    for (const i of view.items) map.set(i.id, i);
    for (const i of items) map.set(i.id, i);
    return map;
  }, [view.items, items]);
  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name ?? "";

  // A picked dish that was archived or deleted meanwhile is in neither list: it is neither shown nor sent.
  const picked = draft.ids.flatMap((id) => dishes.get(id) ?? []);
  const visibleIds = picked.map((d) => d.id);
  const full = picked.length >= MAX;
  const pool = items.filter((i) => !visibleIds.includes(i.id));
  const matches = pool.filter((i) => matchesSearch([i.name, categoryName(i.category_id)], query));
  const live = picked.filter((d) => d.available);

  // Keep the keyboard on the button that was pressed after a move re-ordered the list (an end button is disabled).
  useEffect(() => {
    for (const key of focusAfter.current) {
      const el = document.querySelector<HTMLElement>(`[data-focus-key="${key}"]:not(:disabled)`);
      if (el) {
        el.focus();
        break;
      }
    }
    focusAfter.current = [];
  }, [draft.ids]);

  function change(patch: Partial<PublicMenuDraft>) {
    setResult(null);
    setDraft((d) => ({ ...d, ...patch }));
  }

  function add(dish: Dish) {
    const ids = addDish(visibleIds, dish.id);
    if (!ids) return;
    change({ ids });
    setQuery("");
    setStatus(C.picked.added(dish.name));
    pickedHeading.current?.focus();
  }
  function remove(dish: Dish) {
    change({ ids: removeDish(visibleIds, dish.id) });
    setStatus(C.picked.removed(dish.name));
    pickedHeading.current?.focus();
  }
  function move(dish: Dish, dir: "up" | "down") {
    const ids = moveDish(visibleIds, dish.id, dir);
    if (!ids) return;
    focusAfter.current = [`${dir}-${dish.id}`, `${dir === "up" ? "down" : "up"}-${dish.id}`];
    change({ ids });
    setStatus(C.picked.moved(dish.name, ids.indexOf(dish.id) + 1, ids.length));
  }

  function discard() {
    setResult(notice("ok", C.discarded));
    setDraft(published);
    setQuery("");
    setStatus("");
  }

  function publish() {
    setResult(null);
    start(async () => {
      const res = await publishPublicPageMenuAction(slug, {
        shown: draft.shown,
        title: draftTitle(draft.title),
        item_ids: visibleIds,
      });
      if (res.ok) {
        const next = asDraft(res.data);
        setPublished(next);
        setDraft(next);
        setResult(notice("ok", C.published));
        router.refresh();
        return;
      }
      setResult(notice("error", settingsErrorText(res.error, res)));
      if (["reauth_required", "signed_out", "not_found"].includes(res.error)) router.refresh();
    });
  }

  const titleTooLong = draft.title.trim().length > PUBLIC_PAGE_MENU_TITLE_MAX;
  const previewNote = !draft.shown
    ? C.preview.hidden
    : picked.length === 0
      ? C.preview.none
      : live.length === 0
        ? C.preview.allUnavailable
        : null;

  return (
    <div className="@container space-y-6">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 className="text-title font-semibold text-ink">{MENU_COPY.title}</h1>
        <MenuTabs current="public" hrefs={tabHrefs} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <p
            role="status"
            className={cn(
              "flex items-center gap-1.5 text-body-sm",
              dirty ? "font-semibold text-warning-ink" : "text-ink-muted",
            )}
          >
            {dirty ? (
              <AlertIcon size={16} aria-hidden="true" />
            ) : (
              <CheckIcon size={16} aria-hidden="true" />
            )}
            {dirty ? C.statusDirty : C.statusClean}
          </p>
          <Button variant="ghost" size="sm" disabled={!dirty || busy} onClick={discard}>
            {C.discard}
          </Button>
          <Button disabled={!dirty || titleTooLong} loading={busy} onClick={publish}>
            {dirty ? C.publish : C.published_label}
          </Button>
        </div>
      </header>

      <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>

      {/* Narrow (a phone, a tablet beside the sidebar): one column, settings first, then the lists, then the
          preview. Wide: the lists left, settings and preview right. `contents` lets the order classes reach the
          grid's children. */}
      <div className="flex flex-col gap-6 @3xl:grid @3xl:grid-cols-[minmax(0,1fr)_380px] @3xl:items-start">
        <div className="contents @3xl:block @3xl:space-y-6">
          <Card as="section" aria-labelledby="public-picked" className="order-2 space-y-3">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2
                id="public-picked"
                ref={pickedHeading}
                tabIndex={-1}
                className="text-heading font-semibold text-ink outline-none"
              >
                {C.picked.title}
              </h2>
              <span className="text-body-sm tabular-nums text-ink-muted">
                {C.picked.counter(picked.length, MAX)}
              </span>
              <span className="text-body-sm text-ink-muted sm:ml-auto">{C.picked.orderNote}</span>
            </div>
            {picked.length === 0 ? (
              <p className="text-body text-ink-muted">{C.picked.empty}</p>
            ) : (
              <ol className="divide-y divide-line">
                {picked.map((dish, i) => (
                  <li key={dish.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                    <span
                      aria-hidden="true"
                      className="w-6 shrink-0 font-serif text-[26px] leading-7 text-ink-subtle tabular-nums"
                    >
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1 basis-44">
                      <p className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-body font-semibold text-ink">{dish.name}</span>
                        <span className="text-body-sm tabular-nums text-ink-muted">
                          {formatMoney(dish.price_minor, format, dish.currency)}
                        </span>
                      </p>
                      {dish.available ? (
                        dish.description ? (
                          <p className="line-clamp-1 text-body-sm text-ink-muted">
                            {dish.description}
                          </p>
                        ) : null
                      ) : (
                        <p className="flex items-start gap-1 text-body-sm font-medium text-warning-ink">
                          <AlertIcon size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
                          {C.picked.unavailable}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="icon"
                        disabled={i === 0}
                        aria-label={C.picked.moveUp(dish.name)}
                        data-focus-key={`up-${dish.id}`}
                        onClick={() => move(dish, "up")}
                      >
                        <ArrowUpIcon size={18} aria-hidden="true" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        disabled={i === picked.length - 1}
                        aria-label={C.picked.moveDown(dish.name)}
                        data-focus-key={`down-${dish.id}`}
                        onClick={() => move(dish, "down")}
                      >
                        <ArrowDownIcon size={18} aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={C.picked.removeLabel(dish.name)}
                        onClick={() => remove(dish)}
                      >
                        {C.picked.remove}
                      </Button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>

          <Card as="section" aria-labelledby="public-add" className="order-3 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 id="public-add" className="text-heading font-semibold text-ink">
                {C.add.title}
              </h2>
              <div className="relative w-full sm:w-64">
                <Input
                  id="public-menu-search"
                  label={C.add.search}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  autoComplete="off"
                  className="w-full pl-11"
                />
                <SearchIcon
                  size={20}
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-[16px] left-3.5 text-ink-muted"
                />
              </div>
            </div>
            {full ? <p className="text-body-sm text-ink-muted">{C.add.full}</p> : null}
            {matches.length === 0 ? (
              <p className="text-body text-ink-muted">
                {items.length === 0
                  ? C.add.noProducts
                  : query.trim() && pool.length > 0
                    ? C.add.noMatch(query.trim())
                    : C.add.allPicked}
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {matches.map((dish) => (
                  <li key={dish.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
                    <div className="min-w-0 flex-1 basis-44">
                      <p className="text-body font-medium text-ink">{dish.name}</p>
                      <p
                        className={cn(
                          "text-body-sm",
                          dish.available ? "text-ink-muted" : "font-medium text-warning-ink",
                        )}
                      >
                        {categoryName(dish.category_id)}
                        {dish.available ? "" : ` · ${C.add.unavailable}`}
                      </p>
                    </div>
                    <span className="text-body font-medium tabular-nums text-ink">
                      {formatMoney(dish.price_minor, format, dish.currency)}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={full}
                      aria-label={C.add.addLabel(dish.name)}
                      onClick={() => add(dish)}
                    >
                      <span aria-hidden="true">+</span> {C.add.add}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="contents @3xl:block @3xl:space-y-6">
          <Card as="section" aria-label={MENU_COPY.tabs.publicPage} className="order-1 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <span id="public-show-label" className="text-body font-semibold text-ink">
                {C.settings.show}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={draft.shown}
                aria-labelledby="public-show-label"
                onClick={() => change({ shown: !draft.shown })}
                className="focus-ring flex min-h-11 items-center gap-2 rounded-pill px-1 text-body-sm font-medium text-ink"
              >
                <span aria-hidden="true">{draft.shown ? C.settings.on : C.settings.off}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-7 w-[46px] items-center rounded-pill p-[3px]",
                    draft.shown ? "justify-end bg-ink" : "justify-start bg-line-strong",
                  )}
                >
                  <span className="size-[22px] rounded-pill bg-canvas" />
                </span>
              </button>
            </div>
            <Input
              id="public-menu-title"
              label={C.settings.title}
              value={draft.title}
              maxLength={PUBLIC_PAGE_MENU_TITLE_MAX}
              onChange={(e) => change({ title: e.target.value })}
              hint={C.settings.titleHint(PUBLIC_PAGE_MENU_DEFAULT_TITLE)}
              error={titleTooLong ? C.settings.titleTooLong : undefined}
            />
          </Card>

          <section
            aria-label={C.preview.title}
            className="order-4 space-y-3 rounded-card border border-line bg-canvas p-5"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="text-body-sm text-ink-muted">{C.preview.caption}</p>
              <a
                href={publicHref}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring inline-flex min-h-11 items-center text-body-sm font-semibold text-brand-ink underline underline-offset-4"
              >
                {C.preview.open}
                <span className="sr-only"> {C.preview.newTab}</span>
              </a>
            </div>
            <MenuHighlights
              shown={draft.shown}
              title={draftTitle(draft.title)}
              dishes={live}
              format={format}
              columns="two"
              headingLevel={3}
            />
            {previewNote ? <p className="text-body text-ink-muted">{previewNote}</p> : null}
          </section>
        </div>
      </div>

      <Modal open={guard.pending !== null} onClose={guard.stay} title={C.leave.title}>
        <p className="text-body text-ink-muted">{C.leave.body}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <Button variant="outline" onClick={guard.stay}>
            {C.leave.stay}
          </Button>
          <Button onClick={guard.leave}>{C.leave.leave}</Button>
        </div>
      </Modal>
    </div>
  );
}
