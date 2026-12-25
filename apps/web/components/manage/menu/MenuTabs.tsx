import Link from "next/link";
import { MENU_COPY } from "@/lib/copy/manage-settings";
import { cn } from "@/components/ui";

/**
 * The "Products / Public page" switch of `/manage/menu` (spec 006 AC 12 and 13a, design screen 13). Plain links, so it
 * works without script; the current one is marked with `aria-current` and a heavier weight as well as its fill.
 * Each target is at least 44 px tall.
 */
export function MenuTabs({
  current,
  hrefs,
}: {
  current: "products" | "public";
  /** Built on the server with `menuTabHrefs`: they carry `/r/<slug>` in path mode. */
  hrefs: { products: string; publicPage: string };
}) {
  const tabs = [
    { key: "products", href: hrefs.products, label: MENU_COPY.tabs.products },
    { key: "public", href: hrefs.publicPage, label: MENU_COPY.tabs.publicPage },
  ] as const;
  return (
    <nav aria-label={MENU_COPY.tabs.label}>
      <ul className="inline-flex gap-0.5 rounded-pill border border-line bg-surface p-[3px]">
        {tabs.map((t) => (
          <li key={t.key}>
            <Link
              href={t.href}
              aria-current={t.key === current ? "page" : undefined}
              className={cn(
                "focus-ring flex min-h-11 items-center rounded-pill px-4 text-body whitespace-nowrap",
                t.key === current
                  ? "bg-ink font-semibold text-canvas"
                  : "font-medium text-ink-muted hover:bg-surface-sunken hover:text-ink",
              )}
            >
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
