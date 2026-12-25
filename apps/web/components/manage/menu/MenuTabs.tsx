import { MENU_COPY } from "@/lib/copy/manage-settings";
import { LinkTabs } from "@/components/ui";

/**
 * The "Products / Public page" switch of `/manage/menu` (spec 006 AC 12 and 13a, design screen 13). `LinkTabs`: plain
 * links, so it works without script; the current one is marked with `aria-current` as well as its fill.
 */
export function MenuTabs({
  current,
  hrefs,
}: {
  current: "products" | "public";
  /** Built on the server with `menuTabHrefs`: they carry `/r/<slug>` in path mode. */
  hrefs: { products: string; publicPage: string };
}) {
  return (
    <LinkTabs
      label={MENU_COPY.tabs.label}
      active={current}
      items={[
        { id: "products", href: hrefs.products, label: MENU_COPY.tabs.products },
        { id: "public", href: hrefs.publicPage, label: MENU_COPY.tabs.publicPage },
      ]}
    />
  );
}
