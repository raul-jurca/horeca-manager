import { connection } from "next/server";
import { getMyTheme } from "@/lib/account/theme";
import { ThemeApplier } from "./ThemeApplier";

/**
 * Applies the signed-in user's theme to the page (spec 010 AC 4). Put it inside <Suspense fallback={null}>
 * in a staff or admin layout: reading the setting needs cookies, and nothing else waits for it. The theme
 * is applied in a layout effect, so a dark user can see one light frame on a hard load (there is no
 * inline script: React refuses scripts rendered on a client navigation).
 */
export async function ThemeSetting() {
  // Supabase's session check reads Date.now(): wait for a real request first.
  await connection();
  const mine = await getMyTheme();
  if (!mine) return null;
  return <ThemeApplier theme={mine.theme} local={mine.local} />;
}
