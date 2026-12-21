import type { MenuCategoryWithItems } from "@/lib/tenant/get-menu";
import { categoryAnchor } from "./MenuSection";

/**
 * Sticky category bar. Plain anchor links, so it works without JavaScript; the
 * chips scroll sideways on a phone. Each chip is at least 44px tall.
 */
export function CategoryNav({
  categories,
}: {
  categories: Pick<MenuCategoryWithItems, "id" | "name">[];
}) {
  return (
    <nav
      aria-label="Menu categories"
      className="sticky top-0 z-10 border-b border-line bg-canvas px-5 sm:px-8"
    >
      <ul className="mx-auto flex w-full max-w-3xl gap-2 overflow-x-auto px-1 py-2">
        {categories.map((c) => (
          <li key={c.id} className="shrink-0">
            <a
              href={`#${categoryAnchor(c.id)}`}
              className="focus-ring inline-flex min-h-11 items-center rounded-pill border border-line-strong bg-surface px-4 text-body font-medium whitespace-nowrap text-ink hover:bg-surface-sunken"
            >
              {c.name}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
