import { LinkTabs } from "@/components/ui";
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
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="text-title font-semibold text-ink">{ORDERS_COPY.title}</h1>
      {canSeeClosed ? (
        <LinkTabs
          label={ORDERS_COPY.tabsLabel}
          active={active}
          items={[
            { id: "open", label: ORDERS_COPY.openTab, href: ordersHref },
            { id: "closed", label: ORDERS_COPY.closedToday, href: `${ordersHref}?tab=closed` },
          ]}
        />
      ) : null}
    </div>
  );
}
