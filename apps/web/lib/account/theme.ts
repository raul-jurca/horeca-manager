import "server-only";
import { cache } from "react";
import { themeSchema, DEFAULT_THEME, type Theme } from "@repo/shared";
import { createClient } from "@/lib/supabase/server";

/**
 * The signed-in user's saved theme (`user_settings`, own row through RLS), or null when nobody is signed
 * in. No row, or a failed read, is the default ('system'): a theme is never worth an error page.
 * Per-request dedupe only. Reads cookies: render it behind <Suspense>.
 */
export const getMyTheme = cache(async (): Promise<Theme | null> => {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data } = await supabase
    .from("user_settings")
    .select("theme")
    .eq("user_id", auth.user.id)
    .maybeSingle();
  const parsed = themeSchema.safeParse(data?.theme);
  return parsed.success ? parsed.data : DEFAULT_THEME;
});
