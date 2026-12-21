import { formatMoney } from "@/lib/format/money";
import { cn } from "@/components/ui";

/**
 * Display form of a price: "42,00 lei". `Intl` prints the ISO code ("42,00 RON");
 * the design README wants "lei" for Romanian leu, so that one suffix is swapped here.
 */
export function priceText(minor: number, currency: string): string {
  return formatMoney(minor, currency).replace(/\s?RON$/, "\u00a0lei");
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
