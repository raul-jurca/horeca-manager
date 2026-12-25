import "server-only";
import {
  publicPageMenuAdminViewSchema,
  publishPublicPageMenuInputSchema,
  type PublicPageMenuAdminView,
} from "@repo/shared";
import { createClient } from "@/lib/supabase/server";
import { loadMenuAdminPage, type MenuAdminPageData } from "./menu";
import { menuTags, runManage } from "./run";

/**
 * The logic of `/manage/menu/public` (spec 006 AC 13a, 13b), called by the Server Action in
 * `app/r/[tenant]/manage/menu/actions.ts` and by the page. The publish drops `tenant:<id>:menu`, the tag of the
 * cached public page section.
 */

/**
 * Publish the section in one definer call: shown or hidden, the title (blank is none) and the ordered dish ids
 * (at most four, the tenant's own, not archived). The tenant is the route's. Answers the new admin view.
 * `too_many_public_items` (MG009), `not_found` (MG010, a dish is gone), `invalid_input` (`detail`: shown, title, item_ids).
 */
export async function publishPublicPageMenu(slug: string, input: unknown) {
  return runManage({
    slug,
    schema: publishPublicPageMenuInputSchema,
    input,
    call: ({ ctx, supabase }, a) =>
      supabase.rpc("manage_publish_public_page_menu", {
        p_tenant_id: ctx.tenant.id,
        p_shown: a.shown,
        p_title: a.title as string, // null for blank: the generated type does not allow null
        p_item_ids: a.item_ids,
      }),
    shape: (d): PublicPageMenuAdminView | null => {
      const view = publicPageMenuAdminViewSchema.safeParse(d);
      return view.success ? view.data : null;
    },
    tags: menuTags,
  });
}

export type PublicMenuAdminPageData = MenuAdminPageData & { view: PublicPageMenuAdminView };

/**
 * What the screen shows: the menu (for the add list) and the published section. The page guard runs first
 * (`loadMenuAdminPage`); any failed or malformed read fails the load (`unavailable`).
 */
export async function loadPublicMenuAdminPage(
  slug: string,
): Promise<{ ok: true; data: PublicMenuAdminPageData } | { ok: false; error: "unavailable" }> {
  const menu = await loadMenuAdminPage(slug, "/manage/menu/public");
  if (!menu.ok) return menu;
  const { data, error } = await (
    await createClient()
  ).rpc("manage_get_public_page_menu", { p_tenant_id: menu.data.tenant.id });
  if (error) return { ok: false, error: "unavailable" };
  const view = publicPageMenuAdminViewSchema.safeParse(data);
  if (!view.success) return { ok: false, error: "unavailable" };
  return { ok: true, data: { ...menu.data, view: view.data } };
}
