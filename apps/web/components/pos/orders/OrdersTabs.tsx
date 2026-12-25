import Link from "next/link";
import { cn } from "@/components/ui";
import { ORDERS_COPY } from "@/lib/copy/pos";

/**
 * Open / Closed today. Plain links, so the closed data is only requested (and only allowed) for the
 * owner and the manager: the tab is not rendered for anyone else.
 */
export function OrdersTabs({
  ordersHref,
  active,
  canSeeClosed,
}: {
  ordersHref: string;
  active: "open" | "closed";
  canSeeClosed: boolean;
}) {
  const tabs = [
    { id: "open", label: ORDERS_COPY.openTab, href: ordersHref },
    ...(canSeeClosed
      ? [{ id: "closed", label: ORDERS_COPY.closedToday, href: `${ordersHref}?tab=closed` }]
      : []),
  ];
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="text-title font-semibold text-ink">{ORDERS_COPY.title}</h1>
      {canSeeClosed ? (
        <nav aria-label={ORDERS_COPY.tabsLabel} className="flex gap-2">
          {tabs.map((t) => (
            <Link
              key={t.id}
              href={t.href}
              aria-current={active === t.id ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center rounded-pill border px-4 text-body font-medium focus-ring",
                active === t.id
                  ? "border-ink bg-ink text-canvas"
                  : "border-line-strong bg-surface text-ink hover:bg-surface-sunken",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
