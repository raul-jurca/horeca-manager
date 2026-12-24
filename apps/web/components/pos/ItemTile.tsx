import type { TenantMoneyFormat } from "@repo/shared";
import { cn } from "@/components/ui";
import { formatMoney } from "@/lib/format/money";
import type { PosMenuItem } from "@/lib/pos/types";

/**
 * A menu item on the order screen. A sold-out item is disabled and says "Sold out" in text.
 * `readOnly` (host) disables the tile without calling the item sold out.
 */
export function ItemTile({
  item,
  format,
  readOnly = false,
  onAdd,
}: {
  item: PosMenuItem;
  format: TenantMoneyFormat;
  readOnly?: boolean;
  onAdd: (item: PosMenuItem) => void;
}) {
  const soldOut = !item.available;
  return (
    <button
      type="button"
      disabled={soldOut || readOnly}
      onClick={() => onAdd(item)}
      className={cn(
        "flex min-h-20 min-w-11 flex-col justify-between gap-1 rounded-md border border-line-strong bg-surface p-3 text-left text-ink",
        "[--focus-gap:var(--hm-surface)] focus-ring",
        "enabled:hover:bg-surface-sunken disabled:cursor-not-allowed disabled:text-ink-subtle",
        soldOut && "bg-surface-sunken",
      )}
    >
      <span className="text-body font-medium">{item.name}</span>
      <span className="flex items-center justify-between gap-2">
        <span className="tn font-mono text-price">
          {formatMoney(item.price_minor, format, item.currency)}
        </span>
        {soldOut ? <span className="text-label font-semibold">Sold out</span> : null}
      </span>
    </button>
  );
}
