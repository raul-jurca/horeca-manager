import type { TenantMoneyFormat } from "@repo/shared";
import { formatMoney } from "@/lib/format/money";
import { cn } from "@/components/ui";

/** Display form of a price in the tenant's format, e.g. "42,00 lei" (see `formatMoney`). */
export function priceText(minor: number, currency: string, format: TenantMoneyFormat): string {
  return formatMoney(minor, format, currency);
}

/** Price in the mono face with tabular figures. */
export function Price({
  minor,
  currency,
  format,
  className,
}: {
  minor: number;
  currency: string;
  format: TenantMoneyFormat;
  className?: string;
}) {
  return (
    <span
      className={cn("font-mono text-price font-medium tabular-nums whitespace-nowrap", className)}
    >
      {priceText(minor, currency, format)}
    </span>
  );
}
