import type { MenuCategoryWithItems } from "@/lib/tenant/get-menu";
import { formatMoney } from "@/lib/format/money";
import { Badge, Card } from "@/components/ui";

export function MenuSection({ category }: { category: MenuCategoryWithItems }) {
  const headingId = `cat-${category.id}`;
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="font-serif text-4xl leading-[1.06] tracking-tight text-ink">
        {category.name}
      </h2>
      <Card as="ul" className="divide-y divide-line py-2">
        {category.items.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-4 py-4">
            <div className="min-w-0 space-y-1">
              <p
                className={`text-heading font-semibold ${item.available ? "text-ink" : "text-ink-muted line-through"}`}
              >
                {item.name}
              </p>
              {item.description ? (
                <p className="text-body text-ink-muted">{item.description}</p>
              ) : null}
              {item.available ? null : <Badge tone="neutral">Indisponibil / Unavailable</Badge>}
            </div>
            <p
              className={`shrink-0 text-price font-medium tabular-nums ${item.available ? "text-ink" : "text-ink-muted"}`}
            >
              {formatMoney(item.price_minor, item.currency)}
            </p>
          </li>
        ))}
      </Card>
    </section>
  );
}
