import { formatMoney } from "@/lib/format/money";
import { cn } from "@/components/ui";

/** Display form of a price, e.g. "42,00 lei" (see `formatMoney`). */
export function priceText(minor: number, currency: string): string {
  return formatMoney(minor, currency);
}

/** Price in the mono face with tabular figures. */
export function Price({
  minor,
  currency,
  className,
}: {
  minor: number;
  currency: string;
  className?: string;
}) {
  return (
    <span
      className={cn("font-mono text-price font-medium tabular-nums whitespace-nowrap", className)}
    >
      {priceText(minor, currency)}
    </span>
  );
}
