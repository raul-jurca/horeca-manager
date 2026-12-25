import { queueTokenSchema } from "@repo/shared";

/**
 * The guest's own queue entry, remembered in this browser per restaurant (spec 005 AC 3), so tapping the push
 * notification (its url is the join page) lands back on the live page. The token is the guest's private link,
 * so it lives in localStorage on this device only. Every access is guarded: storage may be blocked or full.
 */

export type StoredEntry = { token: string; push: boolean };

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const storageKey = (slug: string) => `hm:queue:${slug}`;

function browserStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readStoredEntry(slug: string, storage = browserStorage()): StoredEntry | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(storageKey(slug));
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { token, push } = value as { token?: unknown; push?: unknown };
    const parsed = queueTokenSchema.safeParse(token);
    return parsed.success ? { token: parsed.data, push: push === true } : null;
  } catch {
    return null;
  }
}

export function storeEntry(slug: string, entry: StoredEntry, storage = browserStorage()): void {
  try {
    storage?.setItem(storageKey(slug), JSON.stringify(entry));
  } catch {
    // storage blocked or full: the guest keeps the link they were redirected to
  }
}

/** Forget the entry. With `token`, only when it is still the stored one (an older tab must not clear a new entry). */
export function clearStoredEntry(slug: string, token?: string, storage = browserStorage()): void {
  try {
    if (!storage) return;
    if (token !== undefined && readStoredEntry(slug, storage)?.token !== token) return;
    storage.removeItem(storageKey(slug));
  } catch {
    // nothing to clear
  }
}
