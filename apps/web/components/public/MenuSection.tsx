import type { TenantMoneyFormat } from "@repo/shared";
import type { MenuCategoryWithItems } from "@/lib/tenant/get-menu";
import { MenuItemRow } from "./MenuItemRow";

export const categoryAnchor = (categoryId: string) => `cat-${categoryId}`;

/**
 * One category: serif title and its item rows. `scroll-mt` clears the sticky
 * category bar. `itemHref` builds the (relative) link to an item page.
 */
export function MenuSection({
  category,
  itemHref,
  format,
}: {
  category: MenuCategoryWithItems;
  itemHref: (itemId: string) => string;
  format: TenantMoneyFormat;
}) {
  const anchor = categoryAnchor(category.id);
  return (
    <section id={anchor} aria-labelledby={`${anchor}-title`} className="scroll-mt-20 space-y-3">
      <h2
        id={`${anchor}-title`}
        className="font-serif text-[32px] leading-10 tracking-tight text-ink sm:text-display-lg sm:leading-[44px]"
      >
        {category.name}
      </h2>
      <ul className="divide-y divide-line rounded-card border border-line bg-surface p-2 shadow-sm">
        {category.items.map((item) => (
          <MenuItemRow key={item.id} item={item} href={itemHref(item.id)} format={format} />
        ))}
      </ul>
    </section>
  );
}
