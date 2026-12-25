import { themeSchema, type Theme } from "@repo/shared";

/**
 * The theme of a demo account, kept in this browser only. Demo accounts are shared by every visitor, so
 * their `user_settings` row is never written (spec 010 AC 7); the choice lives in `localStorage` and
 * applies to this browser. Client-side only: every function is safe to call during SSR (it does nothing).
 */
const KEY = "hm-demo-theme";
const EVENT = "hm-demo-theme-change";

export function readLocalTheme(): Theme | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = themeSchema.safeParse(window.localStorage.getItem(KEY));
    return parsed.success ? parsed.data : null;
  } catch {
    return null; // storage blocked
  }
}

export function writeLocalTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    // storage blocked: the choice lasts until the page is closed
  }
  window.dispatchEvent(new Event(EVENT));
}

/** For `useSyncExternalStore`. */
export function subscribeLocalTheme(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
