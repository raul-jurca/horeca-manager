import type { MenuCategoryWithItems } from "@/lib/tenant/get-menu";
import { formatMoney } from "@/lib/format/money";

export function MenuSection({ category }: { category: MenuCategoryWithItems }) {
  const headingId = `cat-${category.id}`;
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="border-b border-neutral-300 pb-1 text-xl font-semibold">
        {category.name}
      </h2>
      <ul className="divide-y divide-neutral-200">
        {category.items.map((item) => (
          <li
            key={item.id}
            className={`flex items-start justify-between gap-4 py-3 ${item.available ? "" : "text-neutral-500"}`}
          >
            <div className="min-w-0">
              <p className={`font-medium ${item.available ? "" : "line-through"}`}>{item.name}</p>
              {item.description ? <p className="text-sm">{item.description}</p> : null}
              {item.available ? null : (
                <p className="mt-1 inline-block rounded border border-neutral-400 px-1.5 text-xs font-medium uppercase">
                  Indisponibil / Unavailable
                </p>
              )}
            </div>
            <p className="shrink-0 font-medium tabular-nums">
              {formatMoney(item.price_minor, item.currency)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
