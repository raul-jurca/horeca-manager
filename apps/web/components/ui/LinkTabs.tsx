import Link from "next/link";
import { listClass, tabClass, type TabItem } from "./tabStyles";

export type LinkTabsProps = {
  /** Names the navigation landmark. */
  label: string;
  items: readonly (TabItem & { href: string; prefetch?: boolean })[];
  /** The `id` of the item that matches the URL; it gets `aria-current="page"`. */
  active: string;
  className?: string;
};

/** Tabs that are links, for state kept in the URL (`?tab=`). A `<nav>` with `aria-current="page"`. */
export function LinkTabs({ label, items, active, className }: LinkTabsProps) {
  return (
    <nav aria-label={label} className={className}>
      <ul className={listClass}>
        {items.map((item) => (
          <li key={item.id}>
            <Link
              href={item.href}
              prefetch={item.prefetch}
              aria-current={item.id === active ? "page" : undefined}
              className={tabClass(item.id === active)}
            >
              {item.label}
              {item.suffix}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
