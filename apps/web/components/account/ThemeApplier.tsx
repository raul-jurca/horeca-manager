"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import type { Theme } from "@repo/shared";
import { resolveTheme } from "@/lib/theme";
import { readLocalTheme, subscribeLocalTheme } from "@/lib/theme-local";

/**
 * Sets `data-theme` on <html> for the staff and admin screens (spec 010 AC 4) and takes it off again when
 * the user leaves them, so public pages stay as they are. 'system' follows `prefers-color-scheme` and
 * reacts when the device switches. Renders nothing.
 *
 * `local` is for demo accounts (shared, never saved): the choice kept in this browser wins over `saved`.
 */
export function ThemeApplier({ theme: saved, local = false }: { theme: Theme; local?: boolean }) {
  const stored = useSyncExternalStore(subscribeLocalTheme, readLocalTheme, () => null);
  const theme = local && stored ? stored : saved;
  useLayoutEffect(() => {
    const root = document.documentElement;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => root.setAttribute("data-theme", resolveTheme(theme, query.matches));
    apply();
    if (theme === "system") query.addEventListener("change", apply);
    return () => {
      query.removeEventListener("change", apply);
      root.removeAttribute("data-theme");
    };
  }, [theme]);
  return null;
}
