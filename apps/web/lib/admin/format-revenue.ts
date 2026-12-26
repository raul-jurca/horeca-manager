import type { TenantMoneyFormat } from "@repo/shared";
import { formatMoney } from "@/lib/format/money";

/**
 * A neutral format for admin usage screens (spec 009 amendment 3, AC 15): no restaurant's own symbol, a dot for
 * decimals, a comma for thousands, the ISO code after the number. `XXX` is the ISO code for "no currency", so every
 * real code takes the "another currency" path of `formatMoney` and prints as its ISO code.
 */
const ADMIN_MONEY_FORMAT: TenantMoneyFormat = {
  currency: "XXX",
  currency_symbol: "",
  symbol_position: "suffix",
  symbol_space: true,
  decimal_separator: ".",
  thousands_separator: ",",
};

/** `1,234.50 RON`: an amount in minor units with its currency's ISO code and decimals. */
export function formatRevenue(minor: number, currency: string): string {
  return formatMoney(minor, ADMIN_MONEY_FORMAT, currency);
}
