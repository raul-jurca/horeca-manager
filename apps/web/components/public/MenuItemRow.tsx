import Link from "next/link";
import type { MenuItem, TenantMoneyFormat } from "@repo/shared";
import { cn } from "@/components/ui";
import { ItemLabels } from "./ItemLabels";
import { Price } from "./Price";
import { RecommendedBadge } from "./RecommendedBadge";

/**
 * One menu row, a link to the item page. The href is relative (`menu/<id>`):
 * from `/r/bistro/menu` and from `bistro.<root>/menu` it resolves to the
 * matching item URL, so the cached page needs no host. Sold-out rows are muted
 * and carry a "Sold out" label (status is text, not colour).
 */
export function MenuItemRow({
  item,
  href,
  format,
}: {
  item: MenuItem;
  href: string;
  format: TenantMoneyFormat;
}) {
  return (
    <li>
      <Link
        href={href}
        className={cn(
          "focus-ring block min-h-11 space-y-1 rounded-lg px-3 py-4 [--focus-gap:var(--hm-surface)] hover:bg-surface-sunken",
          !item.available && "text-ink-muted",
        )}
      >
        <span className="flex items-baseline justify-between gap-4">
          <span
            className={cn(
              "min-w-0 text-heading font-semibold",
              item.available ? "text-ink" : "text-ink-muted",
            )}
          >
            {item.name}
          </span>
          <Price
            minor={item.price_minor}
            currency={item.currency}
            format={format}
            className={item.available ? "text-ink" : "text-ink-muted"}
          />
        </span>
        {item.featured ? (
          <span className="block">
            <RecommendedBadge />
          </span>
        ) : null}
        {item.available ? null : (
          <span className="inline-block rounded-sm border border-line-strong px-2 py-0.5 text-label font-medium text-ink-muted">
            Sold out
          </span>
        )}
        {item.description ? (
          <span className="line-clamp-2 block text-body text-ink-muted">{item.description}</span>
        ) : null}
        <ItemLabels allergens={item.allergens} dietary={item.dietary} />
      </Link>
    </li>
  );
}
