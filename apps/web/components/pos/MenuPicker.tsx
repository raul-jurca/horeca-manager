"use client";

import type { TenantMoneyFormat } from "@repo/shared";
import { useId, useState } from "react";
import { SearchIcon, cn } from "@/components/ui";
import { BILL_COPY } from "@/lib/copy/pos";
import type { PosMenuCategory, PosMenuItem } from "@/lib/pos/types";
import { ItemTile } from "./ItemTile";

/** Category chips, a search box and the item grid. Filtering is local; adding calls `onAdd`. */
export function MenuPicker({
  menu,
  format,
  readOnly,
  onAdd,
  canToggleAvailable = false,
  onToggleAvailable,
  busy = false,
}: {
  menu: PosMenuCategory[];
  format: TenantMoneyFormat;
  readOnly: boolean;
  onAdd: (item: PosMenuItem) => void;
  /** Waiter, manager and owner may switch an item sold out; the host sees no switch. */
  canToggleAvailable?: boolean;
  onToggleAvailable?: (item: PosMenuItem) => void;
  /** A write is running: the switch waits. */
  busy?: boolean;
}) {
  const searchId = useId();
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();

  const visible = menu
    .filter((c) => categoryId === null || c.id === categoryId)
    .map((c) => ({
      ...c,
      items: c.items.filter(
        (i) =>
          q === "" ||
          i.name.toLowerCase().includes(q) ||
          (i.description ?? "").toLowerCase().includes(q),
      ),
    }))
    .filter((c) => c.items.length > 0);

  if (menu.every((c) => c.items.length === 0)) {
    return (
      <section aria-label="Menu" className="rounded-card border border-line bg-surface p-6">
        <p className="text-heading font-semibold text-ink">The menu is empty</p>
        <p className="text-body text-ink-muted">Add menu items before taking orders.</p>
      </section>
    );
  }

  return (
    <section aria-label="Menu" className="flex flex-col gap-3">
      <div className="relative">
        <label htmlFor={searchId} className="sr-only">
          Search the menu
        </label>
        <SearchIcon
          size={18}
          className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-subtle"
        />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search the menu"
          className="min-h-12 w-full rounded-field border border-line-strong bg-surface pr-4 pl-11 text-base text-ink placeholder:text-ink-subtle focus-ring [--focus-gap:var(--hm-canvas)]"
        />
      </div>

      <div
        role="group"
        aria-label="Categories"
        className="-mx-1 flex gap-2 overflow-x-auto px-1 py-1"
      >
        {[{ id: null, name: "All" }, ...menu].map((c) => (
          <button
            key={c.id ?? "all"}
            type="button"
            aria-pressed={categoryId === c.id}
            onClick={() => setCategoryId(c.id)}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center rounded-pill border px-4 text-body font-medium focus-ring",
              categoryId === c.id
                ? "border-ink bg-ink text-canvas"
                : "border-line-strong bg-surface text-ink hover:bg-surface-sunken",
            )}
          >
            {c.name}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p
          role="status"
          className="rounded-card border border-line bg-surface p-6 text-body text-ink-muted"
        >
          No items match.
        </p>
      ) : (
        visible.map((c) => (
          <div key={c.id} className="flex flex-col gap-2">
            <h2 className="text-heading font-semibold text-ink">{c.name}</h2>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {c.items.map((item) => (
                <li key={item.id} className="flex flex-col gap-1">
                  <ItemTile item={item} format={format} readOnly={readOnly} onAdd={onAdd} />
                  {canToggleAvailable && onToggleAvailable ? (
                    <button
                      type="button"
                      onClick={() => onToggleAvailable(item)}
                      aria-label={`${item.available ? BILL_COPY.markSoldOut : BILL_COPY.markAvailable}: ${item.name}`}
                      disabled={busy}
                      className="inline-flex min-h-11 items-center justify-center rounded-pill border border-line-strong bg-surface px-3 text-body-sm font-medium text-ink hover:bg-surface-sunken focus-ring [--focus-gap:var(--hm-canvas)]"
                    >
                      {item.available ? BILL_COPY.markSoldOut : BILL_COPY.markAvailable}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
