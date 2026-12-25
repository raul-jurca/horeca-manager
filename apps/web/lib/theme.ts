import type { Theme } from "@repo/shared";

/** The `data-theme` value for a saved theme: 'system' follows the device (`prefers-color-scheme`). */
export function resolveTheme(theme: Theme, prefersDark: boolean): "light" | "dark" {
  if (theme === "system") return prefersDark ? "dark" : "light";
  return theme;
}
