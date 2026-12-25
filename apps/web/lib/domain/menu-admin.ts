import type { MenuItem, TenantMoneyFormat } from "@repo/shared";
import { currencyDecimals } from "@/lib/format/money";

/** Pure helpers of the menu admin page (spec 006 AC 10, 12). No framework imports. */

/** Case-insensitive match on the item name; a blank query matches everything. */
export function filterItems<T extends Pick<MenuItem, "name" | "category_id">>(
  items: readonly T[],
  categoryId: string | null,
  query: string,
): T[] {
  const q = query.trim().toLocaleLowerCase();
  return items.filter(
    (i) =>
      (categoryId === null || i.category_id === categoryId) &&
      (q === "" || i.name.toLocaleLowerCase().includes(q)),
  );
}

/** A price as it is typed in the field: the tenant's decimal separator, no thousands separator ("14,00"). */
export function priceInputText(minor: number, format: TenantMoneyFormat): string {
  const decimals = currencyDecimals(format.currency);
  const digits = String(minor).padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  return decimals > 0
    ? `${whole}${format.decimal_separator}${digits.slice(digits.length - decimals)}`
    : whole;
}

/** The position an item has among its category's items: where up/down buttons move it. */
export function neighbourIndex(
  items: readonly { id: string }[],
  id: string,
  direction: "up" | "down",
): number | null {
  const at = items.findIndex((i) => i.id === id);
  if (at < 0) return null;
  const to = direction === "up" ? at - 1 : at + 1;
  return to < 0 || to >= items.length ? null : to;
}

export type Box = { left: number; top: number; right: number; bottom: number };

/**
 * The index a dragged tab would drop at: the box under the pointer, else the box whose centre is nearest (a gap
 * between two tabs, or a pointer outside the row). `fallback` when there are no boxes.
 */
export function dropIndexAt(boxes: readonly Box[], x: number, y: number, fallback: number): number {
  let best = fallback;
  let bestDistance = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]!;
    if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return i;
    const dx = (b.left + b.right) / 2 - x;
    const dy = (b.top + b.bottom) / 2 - y;
    const d = dx * dx + dy * dy;
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  return best;
}

/**
 * The input of the one call that flips the Recommended star (the other fields are the item's own, `available` null
 * leaves it as it is). THE ONE PLACE to swap when a featured-only action exists.
 */
export function featuredToggleInput(item: MenuItem) {
  return {
    item_id: item.id,
    category_id: item.category_id,
    name: item.name,
    description: item.description,
    price_minor: item.price_minor,
    allergens: item.allergens,
    dietary: item.dietary,
    available: null,
    featured: !item.featured,
  };
}
