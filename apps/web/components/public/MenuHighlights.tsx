import { PUBLIC_PAGE_MENU_DEFAULT_TITLE } from "@repo/shared";
import type { AllergenCode, DietaryCode, TenantMoneyFormat } from "@repo/shared";
import { cn } from "@/components/ui";
import { ItemLabels } from "./ItemLabels";
import { Price } from "./Price";

export type HighlightDish = {
  id: string;
  name: string;
  description: string | null;
  price_minor: number;
  currency: string;
  allergens: readonly AllergenCode[];
  dietary: readonly DietaryCode[];
};

/**
 * The "From the menu" section of the public page (spec 006 AC 13a): the title (a blank one shows the default) and the
 * picked dishes in order, with prices in the restaurant's format. Nothing when it is hidden or has no dish; the
 * "See the menu" button is outside it and always stays. The admin preview uses it too (`columns="two"`); the page
 * lets the container decide (one column on a phone, two, then four).
 */
export function MenuHighlights({
  shown,
  title,
  dishes,
  format,
  columns = "responsive",
  headingLevel = 2,
}: {
  shown: boolean;
  title: string | null;
  dishes: readonly HighlightDish[];
  format: TenantMoneyFormat;
  columns?: "responsive" | "two";
  headingLevel?: 2 | 3;
}) {
  if (!shown || dishes.length === 0) return null;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const heading = title?.trim() || PUBLIC_PAGE_MENU_DEFAULT_TITLE;
  return (
    <section aria-labelledby="menu-highlights-title" className="@container space-y-3">
      <Heading
        id="menu-highlights-title"
        className="font-serif text-[32px] leading-10 tracking-tight text-ink"
      >
        {heading}
      </Heading>
      <ul
        className={cn(
          "grid gap-3",
          columns === "two" ? "grid-cols-2" : "grid-cols-1 @sm:grid-cols-2 @2xl:grid-cols-4",
        )}
      >
        {dishes.map((dish) => (
          <li
            key={dish.id}
            className="flex min-h-28 flex-col gap-1 rounded-card border border-line bg-surface p-4 shadow-sm"
          >
            <span className="text-body font-semibold text-ink">{dish.name}</span>
            {dish.description ? (
              <span className="line-clamp-2 text-body-sm text-ink-muted">{dish.description}</span>
            ) : null}
            <ItemLabels allergens={dish.allergens} dietary={dish.dietary} />
            <span className="mt-auto pt-2">
              <Price
                minor={dish.price_minor}
                currency={dish.currency}
                format={format}
                className="text-ink"
              />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
