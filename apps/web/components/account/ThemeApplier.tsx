"use client";

import { useLayoutEffect } from "react";
import type { Theme } from "@repo/shared";
import { resolveTheme } from "@/lib/theme";

/**
 * Sets `data-theme` on <html> for the staff and admin screens (spec 010 AC 4) and takes it off again when
 * the user leaves them, so public pages stay as they are. 'system' follows `prefers-color-scheme` and
 * reacts when the device switches. Renders nothing.
 */
export function ThemeApplier({ theme }: { theme: Theme }) {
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
