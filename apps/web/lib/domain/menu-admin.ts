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
