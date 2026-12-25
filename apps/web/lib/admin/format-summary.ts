import type { TenantMoneyFormat } from "@repo/shared";
import { formatMoney } from "@/lib/format/money";

/** One amount (1 234.50 major units) in the restaurant's own format: "1.234,50 lei". For the list and details. */
export function moneyFormatSummary(format: TenantMoneyFormat): string {
  return formatMoney(123450, format);
}
