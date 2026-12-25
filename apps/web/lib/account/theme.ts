import "server-only";
import { cache } from "react";
import { themeSchema, DEFAULT_THEME, type Theme } from "@repo/shared";
import { createClient } from "@/lib/supabase/server";
import { isDemoOnlyAccount, loadMyTenants } from "./memberships";

/**
 * The signed-in user's theme (`user_settings`, own row through RLS), or null when nobody is signed in.
 * No row, or a failed read, is the default ('system'): a theme is never worth an error page.
 * `local` is true for a demo-only account: its row is shared and never written, so the browser keeps the
 * choice (`lib/theme-local.ts`). If the memberships cannot be read it is `false`: the saved theme is used.
 * Per-request dedupe only. Reads cookies: render it behind <Suspense>.
 */
export const getMyTheme = cache(async (): Promise<{ theme: Theme; local: boolean } | null> => {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const [settings, tenants] = await Promise.all([
    supabase.from("user_settings").select("theme").eq("user_id", auth.user.id).maybeSingle(),
    loadMyTenants(supabase, auth.user.id),
  ]);
  const parsed = themeSchema.safeParse(settings.data?.theme);
  return {
    theme: parsed.success ? parsed.data : DEFAULT_THEME,
    local: tenants ? isDemoOnlyAccount(tenants) : false,
  };
});
