import { PUBLIC_PAGE_MENU_MAX_ITEMS } from "@repo/shared";

/**
 * The on-screen draft of the menu section on the public page (spec 006 AC 13a). There is no stored draft: the
 * screen holds it until "Publish". Pure: no framework imports. The database enforces the same limit (MG009).
 */
export type PublicMenuDraft = { shown: boolean; title: string; ids: readonly string[] };

/** Add a dish at the end. `null` when the page is full or the dish is already there (the UI refuses; so does the database). */
export function addDish(ids: readonly string[], id: string): string[] | null {
  if (ids.length >= PUBLIC_PAGE_MENU_MAX_ITEMS || ids.includes(id)) return null;
  return [...ids, id];
}

export function removeDish(ids: readonly string[], id: string): string[] {
  return ids.filter((x) => x !== id);
}

/** Swap a dish with its neighbour. `null` at an end (the first can't go up, the last can't go down) or when absent. */
export function moveDish(ids: readonly string[], id: string, dir: "up" | "down"): string[] | null {
  const at = ids.indexOf(id);
  const to = dir === "up" ? at - 1 : at + 1;
  if (at < 0 || to < 0 || to >= ids.length) return null;
  const next = [...ids];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return next;
}

/** The title that is stored: trimmed, blank is none (the page then shows the default). */
export const draftTitle = (title: string): string | null => title.trim() || null;

/** Unpublished changes: the toggle, the title (blank equals none) or the dishes and their order differ. */
export function isDirty(draft: PublicMenuDraft, published: PublicMenuDraft): boolean {
  return (
    draft.shown !== published.shown ||
    draftTitle(draft.title) !== draftTitle(published.title) ||
    draft.ids.length !== published.ids.length ||
    draft.ids.some((id, i) => id !== published.ids[i])
  );
}
